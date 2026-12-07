package com.gitworld.config;

import com.gitworld.terminal.TerminalWebSocketHandler;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    private final RepoEventsWebSocketHandler repoEventsHandler;
    private final TerminalWebSocketHandler terminalHandler;

    public WebSocketConfig(RepoEventsWebSocketHandler repoEventsHandler, TerminalWebSocketHandler terminalHandler) {
        this.repoEventsHandler = repoEventsHandler;
        this.terminalHandler = terminalHandler;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(repoEventsHandler, "/ws/events").setAllowedOriginPatterns("*");
        registry.addHandler(terminalHandler, "/ws/terminal").setAllowedOriginPatterns("*");
    }
}
