package com.easytest.core.feature.support;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import org.springframework.stereotype.Component;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Masks credentials in execution reports before they leave the executor. */
@Component
public class SensitiveDataMasker {

    public static final String MASK = "******";
    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "password", "passwd", "pwd", "secret", "token", "accesstoken", "refreshtoken",
            "authorization", "apikey", "api_key", "accesskey", "access_key", "secretkey",
            "secret_key", "clientsecret", "client_secret", "cookie", "setcookie", "set-cookie",
            "credential", "credentials");
    private static final Pattern INLINE = Pattern.compile(
            "(?i)(password|passwd|pwd|secret|token|authorization|api[_-]?key|access[_-]?key)\\s*[:=]\\s*(\"[^\"]*\"|'[^']*'|[^,;\\s]+)");

    private final ObjectMapper objectMapper;

    public SensitiveDataMasker(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public JsonNode mask(JsonNode node) {
        if (node == null) return null;
        return walk(node.deepCopy());
    }

    public String maskInline(String text) {
        if (text == null || text.isBlank()) return text;
        return INLINE.matcher(text).replaceAll("$1=" + MASK);
    }

    private JsonNode walk(JsonNode node) {
        if (node == null) return null;
        if (node.isObject()) {
            ObjectNode object = (ObjectNode) node;
            object.fields().forEachRemaining(entry -> {
                String key = entry.getKey();
                if (isSensitiveKey(key)) {
                    object.set(key, TextNode.valueOf(MASK));
                } else {
                    object.set(key, walk(entry.getValue()));
                }
            });
            return object;
        }
        if (node.isArray()) {
            ArrayNode array = (ArrayNode) node;
            for (int i = 0; i < array.size(); i++) array.set(i, walk(array.get(i)));
            return array;
        }
        if (node.isTextual()) {
            String text = node.asText();
            String masked = maskInline(text);
            if (!masked.equals(text)) return TextNode.valueOf(masked);
            if (text.startsWith("{") || text.startsWith("[")) {
                try {
                    JsonNode parsed = objectMapper.readTree(text);
                    JsonNode walked = walk(parsed);
                    return TextNode.valueOf(objectMapper.writeValueAsString(walked));
                } catch (Exception ignored) {
                    // not JSON; keep inline-masked text
                }
            }
        }
        return node;
    }

    private boolean isSensitiveKey(String key) {
        if (key == null) return false;
        String normalized = key.toLowerCase(Locale.ROOT).replace("-", "").replace("_", "");
        return SENSITIVE_KEYS.contains(normalized);
    }
}
