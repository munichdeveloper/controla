package de.atstck.controla.security;

import de.atstck.controla.user.UserRepository;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;

/** Shared revocation hook for logout-all, password changes and future 2FA enable/disable flows. */
@Service
public class SessionVersionService {
    private final UserRepository users;
    private final CustomUserDetailsService userDetails;

    public SessionVersionService(UserRepository users, CustomUserDetailsService userDetails) {
        this.users = users;
        this.userDetails = userDetails;
    }

    @Transactional
    public void revokeAll(String username) {
        requireUser(users.incrementSessionVersion(username), username);
        invalidateAfterCommit(username);
    }

    @Transactional
    public void changePassword(String username, String encodedPassword) {
        requireUser(users.changePasswordAndIncrementSessionVersion(username, encodedPassword, LocalDateTime.now()), username);
        invalidateAfterCommit(username);
    }

    private void requireUser(int updated, String username) {
        if (updated != 1) throw new UsernameNotFoundException(username);
    }

    private void invalidateAfterCommit(String username) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            // Evict only after commit: a concurrent cache fill must not reload the old DB version.
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    userDetails.evictSessionUser(username);
                }
            });
        } else {
            userDetails.evictSessionUser(username);
        }
    }
}
