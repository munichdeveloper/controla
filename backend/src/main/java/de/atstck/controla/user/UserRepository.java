package de.atstck.controla.user;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByUsername(String username);
    Optional<User> findByEmail(String email);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update User u set u.sessionVersion = u.sessionVersion + 1 where u.username = :username")
    int incrementSessionVersion(@Param("username") String username);

    // Update credentials and revoke sessions atomically, including concurrent revocations.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update User u set u.password = :password, u.sessionVersion = u.sessionVersion + 1, "
            + "u.updatedAt = :updatedAt where u.username = :username")
    int changePasswordAndIncrementSessionVersion(@Param("username") String username, @Param("password") String password,
                                                 @Param("updatedAt") LocalDateTime updatedAt);

    boolean existsByUsername(String username);
    boolean existsByEmail(String email);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.username = :username")
    Optional<User> findByUsernameForUpdate(@Param("username") String username);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id")
    Optional<User> findByIdForUpdate(@Param("id") Long id);
}

