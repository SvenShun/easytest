package com.easytest.apiexec.report;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SensitiveDataMaskerTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final SensitiveDataMasker masker = new SensitiveDataMasker(mapper);

    @Test
    void masksObjectKeysAndNestedJsonStrings() throws Exception {
        var input = mapper.readTree("""
                {"variables":{"username":"tester","password":"secret","token":"abc"},
                 "request":{"headers":{"Authorization":"Bearer abc"},
                 "body":"{\\"username\\":\\"tester\\",\\"password\\":\\"secret\\"}"}}
                """);
        var masked = masker.mask(input);
        assertThat(masked.at("/variables/password").asText()).isEqualTo("******");
        assertThat(masked.at("/variables/token").asText()).isEqualTo("******");
        assertThat(masked.at("/request/headers/Authorization").asText()).isEqualTo("******");
        assertThat(masked.at("/request/body").asText()).contains("******").doesNotContain("secret");
    }

    @Test
    void masksInlineCredentials() {
        assertThat(masker.maskInline("username=tester&password=secret"))
                .contains("password=******").doesNotContain("secret");
    }
}
