package de.atstck.controla.config;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.Map;

/**
 * Liefert für ungültige Parameter bzw. Request-Bodies HTTP 400 mit kurzer Meldung
 * (ohne interne Details), statt über /error als 401 zu enden.
 */
@RestControllerAdvice
public class RequestErrorAdvice {

    @ExceptionHandler({MethodArgumentTypeMismatchException.class, MissingServletRequestParameterException.class})
    public ResponseEntity<Map<String, String>> invalidParameter() {
        return badRequest("request.invalidParameter");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, String>> invalidBody() {
        return badRequest("request.invalidBody");
    }

    private ResponseEntity<Map<String, String>> badRequest(String key) {
        String message = ApiMessages.get(ApiMessages.requestLocale(), key);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "bad_request", "message", message));
    }
}
