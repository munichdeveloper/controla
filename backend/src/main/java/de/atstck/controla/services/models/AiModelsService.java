package de.atstck.controla.services.models;

import de.atstck.controla.services.ServiceCatalogService;
import org.springframework.stereotype.Service;

import java.util.List;

/** AI models used by the workflows of an instance, with shutdown dates. Workflow data comes from the service catalog cache. */
@Service
public class AiModelsService {

    private final ServiceCatalogService catalogService;
    private final AiModelDetector detector;
    private final ModelShutdownService shutdownService;

    public AiModelsService(ServiceCatalogService catalogService, AiModelDetector detector,
            ModelShutdownService shutdownService) {
        this.catalogService = catalogService;
        this.detector = detector;
        this.shutdownService = shutdownService;
    }

    /**
     * @throws java.util.NoSuchElementException                      unknown instance or instance of another tenant
     * @throws IllegalStateException                                 instance is archived
     * @throws de.atstck.controla.services.ServiceCatalogException  n8n unreachable or API key rejected
     */
    public AiModelsDto modelsForCurrentTenant(String externalId, boolean refresh) {
        ServiceCatalogService.WorkflowSnapshot snapshot = catalogService.workflowsForCurrentTenant(externalId, refresh);
        List<AiModelFinding> findings = detector.detect(externalId, snapshot.n8nVersion(), snapshot.workflows());
        return new AiModelsDto(externalId, snapshot.scannedAt(), shutdownService.current().updatedAt(),
                AiModelsDto.Summary.of(findings), findings);
    }
}
