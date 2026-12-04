package de.atstck.controla.services;

import de.atstck.controla.instance.Instance;
import de.atstck.controla.instance.InstanceCredentialService;
import de.atstck.controla.instance.InstanceRepository;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.N8nApiClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class ServiceCatalogService {

    private static final Logger logger = LoggerFactory.getLogger(ServiceCatalogService.class);
    static final Duration CACHE_TTL = Duration.ofMinutes(5);

    private record Scan(Instant scannedAt, int workflowCount, List<DetectedService> services, Instant expiresAt) {
    }

    private final InstanceRepository instanceRepository;
    private final InstanceCredentialService credentialService;
    private final N8nApiClient n8nApiClient;
    private final ServiceDetector detector;
    private final ServiceProbeStatusProvider probeProvider;
    private final Clock clock;
    private final Map<String, Scan> cache = new ConcurrentHashMap<>();

    @Autowired
    public ServiceCatalogService(InstanceRepository instanceRepository, InstanceCredentialService credentialService,
            N8nApiClient n8nApiClient, ServiceDetector detector, ServiceProbeStatusProvider probeProvider) {
        this(instanceRepository, credentialService, n8nApiClient, detector, probeProvider, Clock.systemUTC());
    }

    ServiceCatalogService(InstanceRepository instanceRepository, InstanceCredentialService credentialService,
            N8nApiClient n8nApiClient, ServiceDetector detector, ServiceProbeStatusProvider probeProvider,
            Clock clock) {
        this.instanceRepository = instanceRepository;
        this.credentialService = credentialService;
        this.n8nApiClient = n8nApiClient;
        this.detector = detector;
        this.probeProvider = probeProvider;
        this.clock = clock;
    }

    /**
     * @throws NoSuchElementException   unknown instance or instance of another tenant
     * @throws IllegalStateException    instance is archived (German message)
     * @throws ServiceCatalogException  n8n unreachable or API key rejected (German message)
     */
    public ServiceCatalogDto catalogForCurrentTenant(String externalId, boolean refresh) {
        String tenantId = TenantContext.getTenantId();
        Instance instance = instanceRepository.findByExternalIdAndTenantId(externalId, tenantId)
                .orElseThrow(() -> new NoSuchElementException("Instance not found"));
        if (instance.getArchivedAt() != null) {
            throw new IllegalStateException("Die Überwachung dieser Instanz ist pausiert. Dienste können nicht ermittelt werden.");
        }
        String cacheKey = tenantId + "/" + externalId;
        Instant now = clock.instant();
        Scan scan = refresh ? null : cache.get(cacheKey);
        if (scan == null || !scan.expiresAt().isAfter(now)) {
            scan = scan(instance, now);
            cache.values().removeIf(entry -> !entry.expiresAt().isAfter(now));
            cache.put(cacheKey, scan);
        }
        return toDto(externalId, scan);
    }

    private Scan scan(Instance instance, Instant now) {
        String apiKey = credentialService.getDecryptedApiKey(instance);
        if (apiKey == null) {
            throw new ServiceCatalogException("Der API-Key dieser Instanz ist nicht verfügbar. Bitte den API-Key neu hinterlegen.");
        }
        List<Map<String, Object>> workflows;
        try {
            workflows = n8nApiClient.getRawWorkflows(instance.getBaseUrl(), apiKey);
        } catch (RuntimeException e) {
            // never log the exception message/stack: it may carry request details
            logger.warn("Reading workflows for service catalog failed: instanceId={}, error={}",
                    instance.getExternalId(), e.getClass().getSimpleName());
            throw new ServiceCatalogException("n8n ist nicht erreichbar oder der API-Key ist ungültig. Bitte Adresse und API-Key der Instanz prüfen.");
        }
        List<Map<String, Object>> list = workflows == null ? List.of() : workflows;
        return new Scan(now, list.size(), detector.detect(list), now.plus(CACHE_TTL));
    }

    private ServiceCatalogDto toDto(String instanceId, Scan scan) {
        Map<String, ServiceProbeStatus> probes = probeProvider.statusFor(instanceId,
                scan.services().stream().map(DetectedService::key).toList());
        if (probes == null) {
            probes = Map.of();
        }
        Map<String, ServiceProbeStatus> finalProbes = probes;
        List<ServiceCatalogDto.Entry> entries = scan.services().stream()
                .map(s -> new ServiceCatalogDto.Entry(s.key(), s.category(), s.label(), s.credentialType(),
                        s.credentialId(), s.credentialName(), s.host(), s.dynamicTargets(), s.usedBy(),
                        finalProbes.get(s.key())))
                .toList();
        return new ServiceCatalogDto(instanceId, scan.scannedAt(), scan.workflowCount(), entries);
    }
}
