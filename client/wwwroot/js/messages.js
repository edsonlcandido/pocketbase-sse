export function connect(baseUrl, token, receiver, container) {
    const url = new URL("api/realtime", baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
    let source;
    let clientId;
    let disposed = false;
    let generation = 0;
    let retry;
    let request;
    let ready = false;
    let queued = [];
    let callbacks = Promise.resolve();
    let scroll;

    function notify(method, ...args) {
        callbacks = callbacks.then(() => disposed ? undefined : receiver.invokeMethodAsync(method, ...args))
            .catch(error => {
                if (!disposed) console.error("Falha ao atualizar o chat.", error);
            });
        return callbacks;
    }

    function open() {
        if (disposed) return;
        const current = ++generation;
        ready = false;
        queued = [];
        source = new EventSource(url);
        source.addEventListener("PB_CONNECT", async event => {
            try {
                clientId = JSON.parse(event.data).clientId;
                request = new AbortController();
                const response = await fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ clientId, subscriptions: ["messages/*"] }),
                    signal: request.signal
                });
                if (disposed || current !== generation) return;
                if (!response.ok) {
                    const terminal = response.status === 401 || response.status === 403;
                    failed(terminal
                        ? "Sessão recusada. Entre novamente para reconectar."
                        : `Falha ao assinar mensagens (HTTP ${response.status}). Tentando reconectar...`, terminal);
                    return;
                }
                // Buffer events until HTTP catch-up finishes, so they cannot advance its cursor.
                const synchronized = await notify("OnConnected");
                if (disposed || current !== generation) return;
                if (!synchronized) {
                    failed("Não foi possível sincronizar o histórico. Tentando reconectar...", false);
                    return;
                }
                ready = true;
                for (const data of queued) notify("OnMessage", data);
                queued = [];
            } catch (error) {
                if (!disposed && current === generation && error.name !== "AbortError") {
                    failed("Não foi possível conectar às mensagens. Tentando reconectar...", false);
                }
            }
        });
        source.addEventListener("messages/*", event => {
            if (disposed || current !== generation) return;
            try {
                const data = JSON.parse(event.data);
                if (ready) notify("OnMessage", data);
                else queued.push(data);
            } catch {
                failed("O servidor enviou uma mensagem inválida. Tentando reconectar...", false);
            }
        });
        source.onerror = () => {
            if (!disposed && current === generation) {
                failed("Conexão interrompida. Tentando reconectar...", false);
            }
        };
    }

    function failed(message, terminal) {
        ++generation;
        source?.close();
        request?.abort();
        ready = false;
        notify("OnDisconnected", message);
        if (!terminal && !disposed) retry = setTimeout(open, 3000);
    }

    open();
    return {
        captureScroll() {
            scroll = {
                height: container.scrollHeight,
                top: container.scrollTop,
                atEnd: container.scrollHeight - container.scrollTop - container.clientHeight < 80
            };
        },
        restoreScroll(older, force) {
            if (older && scroll) container.scrollTop = scroll.top + container.scrollHeight - scroll.height;
            else if (force || scroll?.atEnd) container.scrollTop = container.scrollHeight;
            scroll = undefined;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            ++generation;
            clearTimeout(retry);
            request?.abort();
            source?.close();
            queued = [];
            if (clientId) {
                // Closing EventSource releases the connection even if this best-effort unsubscribe fails.
                fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ clientId, subscriptions: [] }),
                    keepalive: true
                }).catch(error => console.debug("A conexão SSE já foi encerrada.", error));
            }
        }
    };
}
