package de.atstck.controla.user;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface UserRecoveryCodeRepository extends JpaRepository<UserRecoveryCode, Long> {
    List<UserRecoveryCode> findByUserIdAndUsedAtIsNull(Long userId);
    void deleteByUserId(Long userId);
}
