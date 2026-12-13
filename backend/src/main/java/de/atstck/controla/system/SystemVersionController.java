package de.atstck.controla.system;

import de.atstck.controla.license.RequiresFeature;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Own version and update hint of the Community Edition. Not {@code /api/version}: that path belongs to the Premium backend. */
@RestController
@RequestMapping("/api/system")
public class SystemVersionController {

    private final UpdateCheckService updateCheckService;

    public SystemVersionController(UpdateCheckService updateCheckService) {
        this.updateCheckService = updateCheckService;
    }

    @GetMapping("/version")
    @RequiresFeature(SystemFeatures.UPDATE_CHECK)
    public VersionInfo version() {
        return updateCheckService.versionInfo();
    }
}
