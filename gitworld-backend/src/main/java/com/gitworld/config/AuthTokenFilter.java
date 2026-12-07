package com.gitworld.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Enforces the per-session Electron token on local API and WebSocket endpoints
 * when gitworld.auth.token is configured.
 */
@Component
public class AuthTokenFilter extends OncePerRequestFilter {

    private final String expectedToken;

    public AuthTokenFilter(@Value("${gitworld.auth.token:}") String expectedToken) {
        this.expectedToken = expectedToken == null ? "" : expectedToken.trim();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        if (expectedToken.isEmpty()) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = request.getRequestURI();
        if (path.equals("/api/health") || (!path.startsWith("/api/") && !path.startsWith("/ws/"))) {
            filterChain.doFilter(request, response);
            return;
        }

        String headerToken = request.getHeader("X-App-Token");
        String queryToken = request.getParameter("token");
        if (expectedToken.equals(headerToken) || expectedToken.equals(queryToken)) {
            filterChain.doFilter(request, response);
            return;
        }

        response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid or missing app token");
    }
}
