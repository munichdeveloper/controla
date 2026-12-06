package de.atstck.controla.security;

import de.atstck.controla.user.User;
import de.atstck.controla.user.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class SessionVersionServiceTest {
    private final UserRepository repository = mock(UserRepository.class);
    private final Clock clock = mock(Clock.class);
    private final CustomUserDetailsService users = new CustomUserDetailsService(repository, clock);
    private final SessionVersionService sessions = new SessionVersionService(repository, users);
    private final User alice = new User("alice", "encoded-not-a-real-password", "alice@example.test");

    @BeforeEach
    void setUp() {
        when(repository.findByUsername("alice")).thenReturn(Optional.of(alice));
        when(repository.incrementSessionVersion("alice")).thenAnswer(call -> {
            alice.setSessionVersion(alice.getSessionVersion() + 1);
            return 1;
        });
    }

    @AfterEach
    void cleanUp() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void jwtLookupsAreCachedForThirtySecondsButPasswordAuthenticationIsFresh() {
        assertThat(version()).isZero();
        alice.setSessionVersion(1);
        when(clock.millis()).thenReturn(29_999L);
        assertThat(version()).isZero();
        verify(repository, times(1)).findByUsername("alice");
        assertThat(((CustomUserDetails) users.loadUserByUsername("alice")).getSessionVersion()).isEqualTo(1);
        when(clock.millis()).thenReturn(30_000L);
        assertThat(version()).isEqualTo(1);
        verify(repository, times(3)).findByUsername("alice");
    }

    @Test
    void revocationImmediatelyEvictsTheCachedVersion() {
        assertThat(version()).isZero();
        sessions.revokeAll("alice");
        assertThat(version()).isEqualTo(1);
        verify(repository, times(2)).findByUsername("alice");
    }

    @Test
    void cacheEvictionWaitsUntilTheEnclosingTransactionCommits() {
        assertThat(version()).isZero();
        TransactionSynchronizationManager.initSynchronization();
        sessions.revokeAll("alice");
        assertThat(version()).isZero();
        for (TransactionSynchronization synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCommit();
        }
        assertThat(version()).isEqualTo(1);
    }

    @Test
    void rollbackDoesNotInvalidateAStillValidSession() {
        assertThat(version()).isZero();
        TransactionSynchronizationManager.initSynchronization();
        sessions.revokeAll("alice");
        alice.setSessionVersion(0); // Simulate the database rollback.
        for (TransactionSynchronization synchronization : TransactionSynchronizationManager.getSynchronizations()) {
            synchronization.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK);
        }
        assertThat(version()).isZero();
        verify(repository, times(1)).findByUsername("alice");
    }

    private int version() {
        return ((CustomUserDetails) users.loadUserForSession("alice")).getSessionVersion();
    }
}
