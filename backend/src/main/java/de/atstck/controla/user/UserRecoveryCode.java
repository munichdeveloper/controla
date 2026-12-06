package de.atstck.controla.user;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "user_recovery_codes")
public class UserRecoveryCode {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(name = "code_hash", nullable = false, length = 60)
    private String codeHash;

    @Column(name = "used_at")
    private LocalDateTime usedAt;

    protected UserRecoveryCode() {}

    public UserRecoveryCode(Long userId, String codeHash) {
        this.userId = userId;
        this.codeHash = codeHash;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getCodeHash() { return codeHash; }
    public LocalDateTime getUsedAt() { return usedAt; }
    public void setUsedAt(LocalDateTime usedAt) { this.usedAt = usedAt; }
}
