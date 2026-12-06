package de.atstck.controla.security;

import de.atstck.controla.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class CustomUserDetailsService implements UserDetailsService {

    private static final Logger log = LoggerFactory.getLogger(CustomUserDetailsService.class);

    private final UserRepository userRepository;

    private static final long SESSION_CACHE_MILLIS = 30_000;
    private static final int MAX_CACHED_USERS = 1024;
    private final Clock clock;
    private final Map<String, CachedUser> sessionUsers = new LinkedHashMap<>();

    @Autowired
    public CustomUserDetailsService(UserRepository userRepository) {
        this(userRepository, Clock.systemUTC());
    }

    CustomUserDetailsService(UserRepository userRepository, Clock clock) {
        this.userRepository = userRepository;
        this.clock = clock;
    }

    // Cache the principal together with its session version so JWT requests do not each query the DB.
    // Password authentication deliberately uses the uncached loadUserByUsername method below.
    public synchronized UserDetails loadUserForSession(String username) {
        long now = clock.millis();
        sessionUsers.values().removeIf(entry -> entry.expiresAt() <= now);
        CachedUser cached = sessionUsers.get(username);
        if (cached != null) return cached.details();
        UserDetails details = loadUserByUsername(username);
        if (sessionUsers.size() >= MAX_CACHED_USERS) {
            sessionUsers.remove(sessionUsers.keySet().iterator().next());
        }
        sessionUsers.put(username, new CachedUser(details, now + SESSION_CACHE_MILLIS));
        return details;
    }

    public synchronized void evictSessionUser(String username) {
        sessionUsers.remove(username);
    }

    private record CachedUser(UserDetails details, long expiresAt) {}

    @Override
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        log.info("Attempting to load user: {}", username);

        de.atstck.controla.user.User user = userRepository.findByUsername(username)
                .orElseThrow(() -> {
                    log.error("User not found: {}", username);
                    return new UsernameNotFoundException("User not found: " + username);
                });

        log.info("User found: {}, enabled: {}, role: {}", user.getUsername(), user.isEnabled(), user.getRole());
        log.debug("Password hash: {}...", user.getPassword().substring(0, 20));

        return new CustomUserDetails(
                user.getUsername(),
                user.getPassword(),
                user.isEnabled(),
                true,
                true,
                true,
                Collections.singletonList(new SimpleGrantedAuthority("ROLE_" + user.getRole())),
                user.getTenantId(),
                user.getSessionVersion()
        );
    }
}

