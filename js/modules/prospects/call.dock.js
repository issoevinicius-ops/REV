import { openGoToOAuthPopup } from './goto.oauth.js';

function getOrCreateDeviceId() {
  const storageKey = 'rev_goto_device_id';
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing) return existing;
    const generated =
      typeof window.crypto?.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getDisplayInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function waitForIceGathering(pc, timeoutMs = 2000) {
  if (!pc || pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onStateChange);
      clearTimeout(timerId);
      resolve();
    };
    const onStateChange = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };
    const timerId = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onStateChange);
  });
}

function parseWsCallEvent(msg) {
  if (!msg || typeof msg !== 'object') return null;

  const envelope =
    msg.data && typeof msg.data === 'object' && !Array.isArray(msg.data) ? msg.data : msg;
  const content =
    envelope.content && typeof envelope.content === 'object' ? envelope.content : envelope;

  const type = String(envelope.type || msg.type || '').toLowerCase();
  const nestedState = String(
    content.state || content.status || envelope.state || envelope.status || ''
  ).toLowerCase();
  const callId =
    typeof content.callId === 'string' && content.callId.trim()
      ? content.callId.trim()
      : typeof msg.callId === 'string' && msg.callId.trim()
        ? msg.callId.trim()
        : null;

  if (type === 'ringing') return { state: 'ringing', callId };
  if (type === 'answered' || type === 'connected') return { state: 'connected', callId };
  if (type === 'ended' || type === 'disconnected' || type === 'hangup') {
    return { state: 'ended', callId };
  }

  if (type === 'update' || type === 'status') {
    if (nestedState === 'ringing') {
      return { state: 'ringing', callId };
    }
    if (
      nestedState === 'answered' ||
      nestedState === 'connected' ||
      nestedState === 'active' ||
      nestedState === 'in_call'
    ) {
      return { state: 'connected', callId };
    }
    if (
      nestedState === 'ended' ||
      nestedState === 'disconnected' ||
      nestedState === 'terminated' ||
      nestedState === 'hungup' ||
      nestedState === 'completed' ||
      nestedState === 'failed'
    ) {
      return { state: 'ended', callId };
    }
  }

  return null;
}

export function createCallDock({ api, onGoToConnected, onInteractionLogged, onPhoneStatusUpdated }) {
  const dockEl = document.getElementById('call-dock');
  const avatarEl = document.getElementById('call-modal-avatar');
  const contactNameEl = document.getElementById('call-modal-contact-name');
  const phoneEl = document.getElementById('call-modal-phone');
  const statusEl = document.getElementById('call-modal-status');
  const popoverEl = document.getElementById('call-popover');
  const errorEl = document.getElementById('call-modal-error');
  const verifyWrap = document.getElementById('call-verify-wrap');
  const verifyQuestionEl = document.getElementById('call-verify-question');
  const verifyValidBtn = document.getElementById('call-verify-valid-btn');
  const verifyInvalidBtn = document.getElementById('call-verify-invalid-btn');
  const verifySkipBtn = document.getElementById('call-verify-skip-btn');
  const muteBtn = document.getElementById('call-mute-btn');
  const hangupBtn = document.getElementById('call-hangup-btn');
  const closeWrap = document.getElementById('call-close-wrap');
  const connectGoToBtn = document.getElementById('call-connect-goto-btn');
  const closeBtn = document.getElementById('call-close-btn');
  const remoteAudioEl = document.getElementById('call-remote-audio');

  const micOnIcon = muteBtn?.querySelector('.icon-mic-on');
  const micOffIcon = muteBtn?.querySelector('.icon-mic-off');

  let callSessionId = 0;
  let activeState = null;
  let previousFocusEl = null;
  let lastCallParams = null;
  let isStartingCall = false;
  let promptDismissTimer = null;
  let pendingVerification = null;
  let isSavingVerification = false;

  function setStatus(text, pillClass = 'is-connecting') {
    if (!statusEl) return;
    statusEl.setAttribute('aria-live', pillClass === 'is-active' ? 'off' : 'polite');
    statusEl.textContent = text;
    statusEl.className = `call-pill-status ${pillClass}`;
  }

  function clearPromptTimer() {
    if (promptDismissTimer) {
      clearTimeout(promptDismissTimer);
      promptDismissTimer = null;
    }
  }

  function schedulePromptDismiss(ms = 12_000) {
    clearPromptTimer();
    if (!pendingVerification) return;
    promptDismissTimer = setTimeout(() => {
      hideDock();
    }, ms);
  }

  function showPostCallPrompt(state, durationSeconds) {
    if (!verifyWrap || !popoverEl) {
      hideDock();
      return;
    }

    clearPromptTimer();
    isSavingVerification = false;
    pendingVerification = {
      sessionId: state.sessionId,
      prospectId: state.prospectId,
      phone: state.phone,
      contactId: state.contactId || null,
      contactName: state.contactName || '',
    };

    const statusLabel =
      durationSeconds > 0
        ? `Encerrada · ${formatDuration(durationSeconds)}`
        : 'Não atendida';
    setStatus(statusLabel, 'is-ended');

    if (errorEl) {
      errorEl.textContent = '';
      errorEl.classList.add('is-hidden');
    }
    if (connectGoToBtn) connectGoToBtn.classList.add('is-hidden');
    if (closeWrap) closeWrap.classList.add('is-hidden');

    if (verifyQuestionEl) {
      verifyQuestionEl.textContent = state.contactName
        ? `O telefone de ${state.contactName} é válido?`
        : 'Este telefone é válido?';
    }
    if (verifyValidBtn) verifyValidBtn.disabled = false;
    if (verifyInvalidBtn) verifyInvalidBtn.disabled = false;
    if (verifySkipBtn) verifySkipBtn.disabled = false;

    verifyWrap.classList.remove('is-hidden');
    popoverEl.classList.remove('is-hidden');
    schedulePromptDismiss(12_000);
  }

  function showError(message, { showConnectGoTo = false } = {}) {
    clearPromptTimer();
    pendingVerification = null;
    if (verifyWrap) verifyWrap.classList.add('is-hidden');
    if (errorEl) {
      errorEl.textContent = message || 'Não foi possível completar a ligação.';
      errorEl.classList.remove('is-hidden');
    }
    setStatus(showConnectGoTo ? 'GoTo não conectado' : 'Falha na ligação', 'is-error');
    if (avatarEl) {
      avatarEl.classList.remove('is-ringing', 'is-active');
    }
    if (muteBtn) muteBtn.disabled = true;
    if (hangupBtn) hangupBtn.disabled = true;
    if (connectGoToBtn) {
      connectGoToBtn.disabled = false;
      connectGoToBtn.textContent = 'Conectar GoTo';
      connectGoToBtn.classList.toggle('is-hidden', !showConnectGoTo);
    }
    if (closeWrap) closeWrap.classList.remove('is-hidden');
    if (popoverEl) popoverEl.classList.remove('is-hidden');
  }

  function clearError() {
    clearPromptTimer();
    pendingVerification = null;
    if (verifyWrap) verifyWrap.classList.add('is-hidden');
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.classList.add('is-hidden');
    }
    if (popoverEl) popoverEl.classList.add('is-hidden');
  }

  function setMutedUI(muted) {
    if (!muteBtn) return;
    muteBtn.classList.toggle('is-muted', muted);
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteBtn.setAttribute('title', muted ? 'Silenciado (clique para ativar)' : 'Mudo');
    if (micOnIcon) micOnIcon.classList.toggle('is-hidden', muted);
    if (micOffIcon) micOffIcon.classList.toggle('is-hidden', !muted);
  }

  function cleanupMediaAndTimers(state) {
    if (!state) return;

    if (state.disconnectTimer) {
      clearTimeout(state.disconnectTimer);
      state.disconnectTimer = null;
    }

    if (state.wsOpenTimer) {
      clearTimeout(state.wsOpenTimer);
      state.wsOpenTimer = null;
    }

    if (state.cancelWsOpen) {
      state.cancelWsOpen();
      state.cancelWsOpen = null;
    }

    if (state.durationTimer) {
      clearInterval(state.durationTimer);
      state.durationTimer = null;
    }

    if (state.ws) {
      try {
        state.ws.onopen = null;
        state.ws.onmessage = null;
        state.ws.onerror = null;
        state.ws.onclose = null;
        if (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING) {
          state.ws.close();
        }
      } catch {
        // ignore close errors
      }
      state.ws = null;
    }

    if (state.pc) {
      try {
        state.pc.onconnectionstatechange = null;
        state.pc.ontrack = null;
        state.pc.close();
      } catch {
        // ignore close errors
      }
      state.pc = null;
    }

    if (state.localStream) {
      try {
        state.localStream.getTracks().forEach((track) => track.stop());
      } catch {
        // ignore stop errors
      }
      state.localStream = null;
    }

    if (remoteAudioEl) {
      remoteAudioEl.pause();
      remoteAudioEl.srcObject = null;
    }
  }

  function hideDock() {
    callSessionId += 1;
    if (activeState) {
      cleanupMediaAndTimers(activeState);
      activeState = null;
    }
    if (avatarEl) avatarEl.classList.remove('is-ringing', 'is-active');
    clearError();
    if (connectGoToBtn) connectGoToBtn.classList.add('is-hidden');
    if (closeWrap) closeWrap.classList.add('is-hidden');
    if (dockEl) dockEl.classList.add('is-hidden');
    document.body.classList.remove('has-active-call');
    lastCallParams = null;

    const focusTarget = previousFocusEl;
    previousFocusEl = null;
    if (dockEl?.contains(document.activeElement) && focusTarget?.isConnected) {
      focusTarget.focus?.();
    }
  }

  function markConnected(state) {
    if (!state || state.sessionId !== callSessionId || state.ended || state.connectedAt) {
      return;
    }
    state.connectedAt = Date.now();
    if (avatarEl) {
      avatarEl.classList.remove('is-ringing');
      avatarEl.classList.add('is-active');
    }
    setStatus('Em ligação · 00:00', 'is-active');

    state.durationTimer = setInterval(() => {
      if (state.sessionId !== callSessionId || state.ended) {
        clearInterval(state.durationTimer);
        state.durationTimer = null;
        return;
      }
      const elapsed = Math.floor((Date.now() - state.connectedAt) / 1000);
      setStatus(`Em ligação · ${formatDuration(elapsed)}`, 'is-active');
    }, 1000);
  }

  async function finalizeCall(
    state,
    { outcome, skipHangup = false, keepOpenWithError = null, showConnectGoTo = false } = {}
  ) {
    if (!state || state.sessionId !== callSessionId || state.ended) return;
    state.ended = true;

    const durationSeconds = state.connectedAt
      ? Math.max(0, Math.round((Date.now() - state.connectedAt) / 1000))
      : 0;

    if (hangupBtn) hangupBtn.disabled = true;
    if (muteBtn) muteBtn.disabled = true;
    if (avatarEl) avatarEl.classList.remove('is-ringing', 'is-active');

    cleanupMediaAndTimers(state);

    if (!keepOpenWithError) {
      setStatus('Encerrando…', 'is-ended');
    }

    if (!skipHangup && state.callId) {
      try {
        await api.webrtcHangup(state.callId);
      } catch {
        // Ignore hangup errors if call already terminated remotely
      }
    }

    if (state.sessionId !== callSessionId) return;

    if (state.callInitiated && state.prospectId && !state.logged) {
      state.logged = true;
      const finalOutcome = outcome || (state.connectedAt ? 'answered' : 'ended');
      try {
        const logResult = await api.webrtcLog({
          prospectId: state.prospectId,
          phone: state.phone,
          contactName: state.contactName,
          callId: state.callId,
          durationSeconds,
          outcome: finalOutcome,
        });
        if (state.sessionId === callSessionId && logResult?.interaction) {
          onInteractionLogged?.(state.prospectId, logResult.interaction);
        }
      } catch {
        // Timeline logging failure should not block closing the call dock
      }
    }

    if (state.sessionId !== callSessionId) return;

    if (keepOpenWithError) {
      showError(keepOpenWithError, { showConnectGoTo });
      return;
    }

    if (state.callInitiated && state.prospectId && state.phone) {
      showPostCallPrompt(state, durationSeconds);
      return;
    }

    hideDock();
  }

  function openWebSocket(channelUrl, state) {
    return new Promise((resolve, reject) => {
      let opened = false;
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(channelUrl);
      } catch (err) {
        reject(err);
        return;
      }

      state.ws = ws;

      const finishOpen = () => {
        if (settled) return;
        settled = true;
        if (state.wsOpenTimer) {
          clearTimeout(state.wsOpenTimer);
          state.wsOpenTimer = null;
        }
        state.cancelWsOpen = null;
        resolve(ws);
      };

      state.cancelWsOpen = finishOpen;
      state.wsOpenTimer = setTimeout(() => {
        if (!opened) {
          finishOpen();
        }
      }, 4000);

      ws.onopen = () => {
        opened = true;
        if (state.wsOpenTimer) {
          clearTimeout(state.wsOpenTimer);
          state.wsOpenTimer = null;
        }
        state.cancelWsOpen = null;
        if (state.sessionId !== callSessionId || state.ended) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          finishOpen();
          return;
        }
        finishOpen();
      };

      ws.onmessage = (event) => {
        if (state.sessionId !== callSessionId || state.ended) return;
        let msg = null;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const parsed = parseWsCallEvent(msg);
        if (!parsed) return;
        if (state.callId && parsed.callId && parsed.callId !== state.callId) {
          return;
        }
        if (parsed.state === 'ringing') {
          if (!state.connectedAt) {
            setStatus('Chamando…', 'is-connecting');
            if (avatarEl) avatarEl.classList.add('is-ringing');
          }
        } else if (parsed.state === 'connected') {
          markConnected(state);
        } else if (parsed.state === 'ended') {
          finalizeCall(state, {
            outcome: state.connectedAt ? 'answered' : 'no_answer',
            skipHangup: true,
          });
        }
      };

      ws.onerror = () => {
        if (!opened) {
          finishOpen();
        }
      };

      ws.onclose = () => {
        if (state.wsOpenTimer) {
          clearTimeout(state.wsOpenTimer);
          state.wsOpenTimer = null;
        }
        state.cancelWsOpen = null;
      };
    });
  }

  async function startCall({ prospectId, phone, contactId = null, contactName, companyName }) {
    if (isStartingCall) return;
    isStartingCall = true;
    try {
      if (activeState && !activeState.ended) {
        await finalizeCall(activeState, {
          outcome: activeState.connectedAt ? 'answered' : 'cancelled',
        });
      }

      lastCallParams = { prospectId, phone, contactId, contactName, companyName };
      const sessionId = ++callSessionId;
      if (activeState) {
        cleanupMediaAndTimers(activeState);
        activeState = null;
      }

    const displayName = (contactName || companyName || 'Contato').trim();
    const state = {
      sessionId,
      prospectId,
      phone: String(phone || '').trim(),
      contactId: contactId || null,
      contactName: (contactName || '').trim(),
      companyName: (companyName || '').trim(),
      deviceId: getOrCreateDeviceId(),
      callId: null,
      callInitiated: false,
      connectedAt: null,
      ended: false,
      logged: false,
      muted: false,
      localStream: null,
      ws: null,
      pc: null,
      durationTimer: null,
      wsOpenTimer: null,
      cancelWsOpen: null,
      disconnectTimer: null,
    };
    activeState = state;

    if (!dockEl || dockEl.classList.contains('is-hidden')) {
      previousFocusEl = document.activeElement;
    }

    if (avatarEl) {
      avatarEl.textContent = getDisplayInitials(displayName);
      avatarEl.classList.remove('is-ringing', 'is-active');
    }
    if (contactNameEl) contactNameEl.textContent = displayName;
    if (phoneEl) phoneEl.textContent = state.phone;
    clearError();
    if (connectGoToBtn) connectGoToBtn.classList.add('is-hidden');
    if (closeWrap) closeWrap.classList.add('is-hidden');
    setMutedUI(false);
    if (muteBtn) muteBtn.disabled = true;
    if (hangupBtn) hangupBtn.disabled = false;
    setStatus('Solicitando microfone…', 'is-connecting');

    if (dockEl) dockEl.classList.remove('is-hidden');
    document.body.classList.add('has-active-call');

    if (!navigator.mediaDevices?.getUserMedia || typeof window.RTCPeerConnection !== 'function') {
      state.ended = true;
      showError(
        'Seu navegador não oferece suporte a chamadas WebRTC (microfone ou RTCPeerConnection indisponível).'
      );
      return;
    }

    try {
      const localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (sessionId !== callSessionId || state.ended) {
        localStream.getTracks().forEach((t) => t.stop());
        return;
      }

      state.localStream = localStream;
      if (muteBtn) muteBtn.disabled = false;
      setStatus('Conectando…', 'is-connecting');

      const session = await api.webrtcSession(state.deviceId);
      if (sessionId !== callSessionId || state.ended) return;

      const resolvedDeviceId = session?.deviceId || state.deviceId;
      state.deviceId = resolvedDeviceId;

      if (session?.channelUrl) {
        await openWebSocket(session.channelUrl, state);
        if (sessionId !== callSessionId || state.ended) return;
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      state.pc = pc;

      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });

      pc.ontrack = (event) => {
        if (sessionId !== callSessionId || state.ended || !remoteAudioEl) return;
        const [stream] = event.streams || [];
        remoteAudioEl.srcObject = stream || new MediaStream([event.track]);
        remoteAudioEl.play().catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        if (sessionId !== callSessionId || state.ended) return;
        const connState = pc.connectionState;
        if (connState === 'connected') {
          if (state.disconnectTimer) {
            clearTimeout(state.disconnectTimer);
            state.disconnectTimer = null;
          }
        } else if (connState === 'disconnected') {
          if (!state.disconnectTimer) {
            state.disconnectTimer = setTimeout(() => {
              state.disconnectTimer = null;
              if (sessionId !== callSessionId || state.ended) return;
              if (pc.connectionState === 'disconnected') {
                finalizeCall(state, {
                  outcome: state.connectedAt ? 'answered' : 'failed',
                  skipHangup: false,
                });
              }
            }, 5000);
          }
        } else if (connState === 'failed' || connState === 'closed') {
          if (state.disconnectTimer) {
            clearTimeout(state.disconnectTimer);
            state.disconnectTimer = null;
          }
          finalizeCall(state, {
            outcome: state.connectedAt ? 'answered' : 'failed',
            skipHangup: connState === 'closed',
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 2000);
      if (sessionId !== callSessionId || state.ended) return;

      const callResult = await api.webrtcCall({
        deviceId: resolvedDeviceId,
        organizationId: session?.organizationId,
        extensionNumber: session?.extensionNumber,
        channelId: session?.channelId,
        phone: state.phone,
        sdp: pc.localDescription?.sdp || offer.sdp,
      });

      if (sessionId !== callSessionId || state.ended) {
        const orphanCallId = callResult?.callId || callResult?.id;
        if (orphanCallId) {
          api.webrtcHangup(orphanCallId).catch(() => {});
        }
        return;
      }

      state.callInitiated = true;
      state.callId = callResult?.callId || callResult?.id || null;

      const answerSdp = callResult?.answerSdp || callResult?.sdp;
      if (!answerSdp) {
        throw new Error('Resposta SDP inválida recebida do GoTo Connect.');
      }

      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      if (sessionId !== callSessionId || state.ended) return;

      if (!state.connectedAt) {
        setStatus('Chamando…', 'is-connecting');
        if (avatarEl) avatarEl.classList.add('is-ringing');
      }
    } catch (err) {
      if (sessionId !== callSessionId || state.ended) return;
      const isNotConnected = err?.code === 'goto_not_connected' || err?.status === 412;
      if (isNotConnected) {
        onGoToConnected?.({ connected: false });
      }
        await finalizeCall(state, {
          outcome: 'failed',
          keepOpenWithError: err?.message || 'Não foi possível iniciar a ligação via WebRTC.',
          showConnectGoTo: isNotConnected,
        });
      }
    } finally {
      isStartingCall = false;
    }
  }

  muteBtn?.addEventListener('click', () => {
    if (!activeState || activeState.ended || !activeState.localStream) return;
    activeState.muted = !activeState.muted;
    const enabled = !activeState.muted;
    activeState.localStream.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
    setMutedUI(activeState.muted);
  });

  hangupBtn?.addEventListener('click', () => {
    if (!activeState || activeState.ended) return;
    finalizeCall(activeState, {
      outcome: activeState.connectedAt ? 'answered' : 'cancelled',
    });
  });

  connectGoToBtn?.addEventListener('click', async () => {
    if (connectGoToBtn.disabled) return;
    connectGoToBtn.disabled = true;
    connectGoToBtn.textContent = 'Conectando…';
    clearError();
    setStatus('Autorizando GoTo…', 'is-connecting');

    try {
      const result = await openGoToOAuthPopup(api);
      if (result?.connected) {
        onGoToConnected?.(result);
        if (lastCallParams) {
          startCall(lastCallParams);
          return;
        }
        hideDock();
        return;
      }
      showError('Autorização GoTo não concluída. Clique em Conectar GoTo para tentar novamente.', {
        showConnectGoTo: true,
      });
    } catch (err) {
      showError(err?.message || 'Não foi possível conectar sua conta GoTo Connect.', {
        showConnectGoTo: true,
      });
    }
  });

  async function submitPostCallVerification(status) {
    if (!pendingVerification || isSavingVerification) return;
    const target = pendingVerification;
    isSavingVerification = true;
    clearPromptTimer();
    if (verifyValidBtn) verifyValidBtn.disabled = true;
    if (verifyInvalidBtn) verifyInvalidBtn.disabled = true;
    if (verifySkipBtn) verifySkipBtn.disabled = true;
    setStatus('Salvando…', 'is-connecting');

    try {
      const result = await api.setPhoneStatus(target.prospectId, {
        phone: target.phone,
        status,
        contact_id: target.contactId,
      });

      if (target.sessionId !== callSessionId) return;

      onPhoneStatusUpdated?.({
        prospectId: target.prospectId,
        phone: target.phone,
        contactId: target.contactId,
        status,
        verification: result?.verification || null,
      });

      if (verifyWrap) verifyWrap.classList.add('is-hidden');
      if (popoverEl) popoverEl.classList.add('is-hidden');
      setStatus(
        status === 'valid' ? 'Marcado como válido' : 'Marcado como inválido',
        status === 'valid' ? 'is-active' : 'is-ended'
      );

      pendingVerification = null;
      promptDismissTimer = setTimeout(() => {
        if (target.sessionId === callSessionId) hideDock();
      }, 750);
    } catch (err) {
      if (target.sessionId !== callSessionId) return;
      isSavingVerification = false;
      if (verifyValidBtn) verifyValidBtn.disabled = false;
      if (verifyInvalidBtn) verifyInvalidBtn.disabled = false;
      if (verifySkipBtn) verifySkipBtn.disabled = false;
      setStatus('Erro ao salvar', 'is-error');
      if (errorEl) {
        errorEl.textContent = err?.message || 'Não foi possível salvar a verificação.';
        errorEl.classList.remove('is-hidden');
      }
      schedulePromptDismiss(8_000);
    }
  }

  verifyValidBtn?.addEventListener('click', () => submitPostCallVerification('valid'));
  verifyInvalidBtn?.addEventListener('click', () => submitPostCallVerification('invalid'));
  verifySkipBtn?.addEventListener('click', () => hideDock());

  dockEl?.addEventListener('mouseenter', () => {
    if (pendingVerification && !isSavingVerification) clearPromptTimer();
  });

  dockEl?.addEventListener('mouseleave', () => {
    if (pendingVerification && !isSavingVerification) schedulePromptDismiss(4_000);
  });

  dockEl?.addEventListener('focusin', () => {
    if (pendingVerification && !isSavingVerification) clearPromptTimer();
  });

  dockEl?.addEventListener('focusout', (e) => {
    if (pendingVerification && !isSavingVerification && !dockEl.contains(e.relatedTarget)) {
      schedulePromptDismiss(4_000);
    }
  });

  closeBtn?.addEventListener('click', () => {
    hideDock();
  });

  dockEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeState?.ended) {
      e.stopPropagation();
      hideDock();
    }
  });

  function forceHangup() {
    if (activeState && !activeState.ended) {
      finalizeCall(activeState, {
        outcome: activeState.connectedAt ? 'answered' : 'cancelled',
      }).catch(() => hideDock());
    } else {
      hideDock();
    }
  }

  return {
    startCall,
    close: hideDock,
    forceHangup,
  };
}
