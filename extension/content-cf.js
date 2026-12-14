(() => {
  const BTN_ID = 'cfcollab-send-btn';

  function injectButton() {
    if (document.getElementById(BTN_ID)) return;

    const statement = document.querySelector('.problem-statement');
    const titleEl = statement?.querySelector('.header .title');
    if (!statement || !titleEl) return;

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'Send to CFCollab';
    Object.assign(btn.style, {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      marginLeft: '12px',
      padding: '4px 10px',
      fontSize: '12px',
      fontWeight: '600',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      color: '#ffffff',
      backgroundColor: '#2c5d94',
      border: '1px solid #1e426c',
      borderRadius: '4px',
      cursor: 'pointer',
      verticalAlign: 'middle',
      lineHeight: '1.3',
    });

    btn.addEventListener('mouseenter', () => {
      if (!btn.disabled) btn.style.backgroundColor = '#1e426c';
    });
    btn.addEventListener('mouseleave', () => {
      if (!btn.disabled) btn.style.backgroundColor = '#2c5d94';
    });

    btn.addEventListener('click', () => {
      const currentStatement = document.querySelector('.problem-statement');
      if (!currentStatement) return;

      btn.disabled = true;
      btn.textContent = 'Sending...';
      btn.style.opacity = '0.75';

      chrome.runtime.sendMessage(
        {
          type: 'CFCOLLAB_SEND_PROBLEM',
          rawHtml: currentStatement.outerHTML,
          url: window.location.href,
        },
        (resp) => {
          btn.disabled = false;
          btn.style.opacity = '1';

          if (chrome.runtime.lastError || !resp?.ok) {
            btn.textContent = resp?.needsServer
              ? 'Open CFCollab once first'
              : resp?.error || 'Failed — click extension icon';
            btn.style.backgroundColor = '#b91c1c';
            btn.style.borderColor = '#991b1b';
            setTimeout(() => {
              btn.textContent = 'Send to CFCollab';
              btn.style.backgroundColor = '#2c5d94';
              btn.style.borderColor = '#1e426c';
            }, 3500);
            return;
          }

          btn.textContent =
            resp.mode === 'created'
              ? `Opened Room #${resp.roomId}`
              : `Sent to #${resp.roomId}`;
          btn.style.backgroundColor = '#047857';
          btn.style.borderColor = '#065f46';

          setTimeout(() => {
            btn.textContent = 'Send to CFCollab';
            btn.style.backgroundColor = '#2c5d94';
            btn.style.borderColor = '#1e426c';
          }, 3000);
        }
      );
    });

    titleEl.appendChild(btn);
  }

  injectButton();
})();
