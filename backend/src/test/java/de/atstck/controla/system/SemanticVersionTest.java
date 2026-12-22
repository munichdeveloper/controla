package de.atstck.controla.system;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SemanticVersionTest {

    private static SemanticVersion v(String s) {
        return SemanticVersion.parse(s).orElseThrow();
    }

    @Test
    void ordersNumericPartsNumerically() {
        assertThat(v("1.5.0")).isLessThan(v("1.5.1"));
        assertThat(v("1.5.1")).isLessThan(v("1.10.0"));
        assertThat(v("1.10.0")).isLessThan(v("2.0.0"));
    }

    @Test
    void preReleaseIsOlderThanRelease() {
        assertThat(v("1.6.0-beta")).isLessThan(v("1.6.0"));
        assertThat(v("1.6.0-beta")).isGreaterThan(v("1.5.9"));
        assertThat(v("1.6.0-beta.2")).isLessThan(v("1.6.0-beta.10"));
        assertThat(v("1.6.0-alpha")).isLessThan(v("1.6.0-beta"));
        assertThat(v("1.6.0-SNAPSHOT")).isLessThan(v("1.6.0"));
    }

    @Test
    void leadingVAndBuildMetadataAreIgnored() {
        assertThat(v("v1.5.0")).isEqualByComparingTo(v("1.5.0"));
        assertThat(v("v1.5.0").normalized()).isEqualTo("1.5.0");
        assertThat(v("1.5.0+build7").normalized()).isEqualTo("1.5.0");
    }

    @Test
    void unparsableTagsAreEmpty() {
        assertThat(SemanticVersion.parse(null)).isEmpty();
        assertThat(SemanticVersion.parse("")).isEmpty();
        assertThat(SemanticVersion.parse("latest")).isEmpty();
        assertThat(SemanticVersion.parse("1.5")).isEmpty();
        assertThat(SemanticVersion.parse("v1.x.0")).isEmpty();
    }
}
