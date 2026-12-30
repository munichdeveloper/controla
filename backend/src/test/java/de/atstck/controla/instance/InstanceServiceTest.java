package de.atstck.controla.instance;

import de.atstck.controla.alerts.InstanceAlertHandler;
import de.atstck.controla.dto.CreateInstanceDto;
import de.atstck.controla.dto.InstanceSummaryDto;
import de.atstck.controla.license.LicenseService;
import de.atstck.controla.security.CryptoService;
import de.atstck.controla.security.TenantContext;
import de.atstck.controla.service.CoreApiClient;
import de.atstck.controla.service.N8nApiClient;
import de.atstck.controla.service.N8nApiClient.SystemInfo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import javax.crypto.SecretKey;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class InstanceServiceTest {

    @Mock
    private CoreApiClient coreApiClient;

    @Mock
    private InstanceRepository instanceRepository;

    @Mock
    private N8nApiClient n8nApiClient;

    @Mock
    private CryptoService cryptoService;

    @Mock
    private LicenseService licenseService;

    @Mock
    private InstanceAlertHandler instanceAlertHandler;

    @Mock
    private SecretKey secretKey;

    private InstanceService instanceService;

    @BeforeEach
    void setUp() {
        instanceService = new InstanceService(
                coreApiClient,
                instanceRepository,
                n8nApiClient,
                cryptoService,
                licenseService,
                instanceAlertHandler,
                new InstanceCredentialService(cryptoService)
        );
    }

    @Test
    void testStatusTransitionErrorToOfflineTriggersAlert() {
        // Arrange: Setup tenant context
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("error");  // Current status is "error"
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("offline", "1.0.0")); // Simulate error -> offline transition


        // Act: Call updateInstanceStatus which should transition from error -> offline
        instanceService.updateInstanceStatus(instance);

        // Assert: Verify that handleInstanceOffline was called
        verify(instanceAlertHandler, times(1)).handleInstanceOffline(instance);
        // Verify that the status was updated to "offline"
        assertEquals("offline", instance.getStatus());
    }

    @Test
    void testStatusTransitionOnlineToOfflineTriggersAlert() {
        // Arrange: Setup tenant context
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");  // Current status is "online"
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("offline", "1.0.0")); // Simulate online -> offline transition


        // Act: Call updateInstanceStatus which should transition from online -> offline
        instanceService.updateInstanceStatus(instance);

        // Assert: Verify that handleInstanceOffline was called
        verify(instanceAlertHandler, times(1)).handleInstanceOffline(instance);
        // Verify that the status was updated to "offline"
        assertEquals("offline", instance.getStatus());
    }

    @Test
    void testStatusTransitionOnlineToErrorTriggersOfflineAlert() {
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("error", "unknown"));

        instanceService.updateInstanceStatus(instance);

        verify(instanceAlertHandler, times(1)).handleInstanceOffline(instance);
        verify(instanceAlertHandler, never()).handleInvalidApiKey(any());
        verify(instanceAlertHandler, never()).handleInstanceOnline(any());
        assertEquals("error", instance.getStatus());
    }

    @Test
    void testStatusTransitionOnlineToErrorOnExceptionTriggersOfflineAlert() {
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenThrow(new RuntimeException("boom"));

        instanceService.updateInstanceStatus(instance);

        verify(instanceAlertHandler, times(1)).handleInstanceOffline(instance);
        verify(instanceAlertHandler, never()).handleInvalidApiKey(any());
        verify(instanceAlertHandler, never()).handleInstanceOnline(any());
        assertEquals("error", instance.getStatus());
    }

    @Test
    void testStatusTransitionOnlineToAuthErrorTriggersInvalidApiKeyOnly() {
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("auth_error", "unknown"));

        instanceService.updateInstanceStatus(instance);

        verify(instanceAlertHandler, times(1)).handleInvalidApiKey(instance);
        verify(instanceAlertHandler, never()).handleInstanceOffline(any());
        verify(instanceAlertHandler, never()).handleInstanceOnline(any());
        assertEquals("error", instance.getStatus());
    }

    @Test
    void testStatusTransitionOfflineToOnlineTriggersAlert() {
        // Arrange: Setup tenant context
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("offline");  // Current status is "offline"
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("online", "1.5.0"));

        when(n8nApiClient.getExecutionErrors(any(), any(), anyInt(), any(Instant.class))).thenReturn(Collections.emptyList());

        // Act: Call updateInstanceStatus which should transition from offline -> online
        instanceService.updateInstanceStatus(instance);

        // Assert: Verify that handleInstanceOnline was called
        verify(instanceAlertHandler, times(1)).handleInstanceOnline(instance);
        // Verify that the status was updated to "online"
        assertEquals("online", instance.getStatus());
    }

    @Test
    void testStatusNoTransitionDoesNotTriggerAlert() {
        // Arrange: Setup tenant context
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");  // Current status is "online"
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("online", "1.0.0"));

        when(n8nApiClient.getExecutionErrors(any(), any(), anyInt(), any(Instant.class))).thenReturn(Collections.emptyList());

        // Act: Call updateInstanceStatus with no status change
        instanceService.updateInstanceStatus(instance);

        // Assert: Verify that no alert handler was called
        verify(instanceAlertHandler, never()).handleInstanceOffline(any());
        verify(instanceAlertHandler, never()).handleInstanceOnline(any());
        // Status should remain "online"
        assertEquals("online", instance.getStatus());
    }

    @Test
    void testStatusTransitionErrorToErrorDoesNotTriggerAlert() {
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("error");
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(LocalDateTime.now());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("error", "unknown"));

        instanceService.updateInstanceStatus(instance);

        verify(instanceAlertHandler, never()).handleInvalidApiKey(any());
        verify(instanceAlertHandler, never()).handleInstanceOffline(any());
        verify(instanceAlertHandler, never()).handleInstanceOnline(any());
        assertEquals("error", instance.getStatus());
    }

    @Test
    void testCreateInstanceLeavesLastSeenAtEmptyUntilFirstSuccessfulContact() {
        TenantContext.setTenantId("test-tenant");

        when(licenseService.getMaxInstances()).thenReturn(-1);
        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.encrypt(any(), any())).thenReturn("encrypted-key");
        when(instanceRepository.save(any(Instance.class))).thenAnswer(invocation -> invocation.getArgument(0));

        InstanceSummaryDto created = instanceService.createInstance(
                new CreateInstanceDto("Unreachable", "https://qa.example.invalid", "test-key"));

        assertNull(created.getLastSeenAt());
    }

    @Test
    void testFirstSuccessfulContactSetsLastSeenAt() {
        TenantContext.setTenantId("test-tenant");

        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("unknown");
        instance.setVersion("unknown");
        assertNull(instance.getLastSeenAt());

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("online", "1.0.0"));

        instanceService.updateInstanceStatus(instance);

        assertEquals("online", instance.getStatus());
        assertNotNull(instance.getLastSeenAt());
    }

    @Test
    void testLastSeenAtKeepsLastSuccessfulContactWhenInstanceGoesOffline() {
        TenantContext.setTenantId("test-tenant");

        LocalDateTime lastContact = LocalDateTime.now().minusHours(2);
        Instance instance = new Instance();
        instance.setId(1L);
        instance.setExternalId("inst_test");
        instance.setTenantId("test-tenant");
        instance.setName("Test Instance");
        instance.setBaseUrl("http://localhost:5678");
        instance.setApiKey("encrypted-key");
        instance.setStatus("online");
        instance.setVersion("1.0.0");
        instance.setLastSeenAt(lastContact);

        when(cryptoService.getMasterKey()).thenReturn(secretKey);
        when(cryptoService.decrypt(any(), any())).thenReturn("decrypted-api-key");
        when(n8nApiClient.getSystemInfo(any(), any()))
                .thenReturn(new SystemInfo("offline", "1.0.0"));

        instanceService.updateInstanceStatus(instance);

        assertEquals("offline", instance.getStatus());
        assertEquals(lastContact, instance.getLastSeenAt());
    }

    @Test
    void testInstanceListIsSortedByNameThenId() {
        TenantContext.setTenantId("test-tenant");
        Instance c = listed(1L, "Charlie");
        Instance b2 = listed(4L, "bravo");
        Instance b1 = listed(3L, "Bravo");
        Instance a = listed(5L, "Änne");
        when(instanceRepository.findByTenantId("test-tenant"))
                .thenReturn(List.of(c, b2, b1, a), List.of(a, b1, c, b2));

        for (int call = 0; call < 2; call++) {
            assertEquals(List.of("inst_5", "inst_3", "inst_4", "inst_1"),
                    instanceService.getInstances(true).stream().map(dto -> dto.getId()).toList());
        }
    }

    private static Instance listed(Long id, String name) {
        Instance instance = new Instance();
        instance.setId(id);
        instance.setExternalId("inst_" + id);
        instance.setTenantId("test-tenant");
        instance.setName(name);
        return instance;
    }
}
