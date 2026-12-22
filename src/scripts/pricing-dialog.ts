/**
 * Native <dialog> controller for the Cloud · Pro waitlist modal.
 * Uses showModal(), provides a backdrop click fallback for browsers
 * without `closedby="any"`, and validates email strictly client-side.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function initPricingDialog(): void {
  const dialog = document.getElementById('waitlist-dialog');
  if (!(dialog instanceof HTMLDialogElement)) return;

  const openTriggers = document.querySelectorAll<HTMLElement>('[data-waitlist-open]');
  const closeTriggers = dialog.querySelectorAll<HTMLElement>('[data-waitlist-close]');
  const form = dialog.querySelector<HTMLFormElement>('[data-waitlist-form]');
  const emailInput = dialog.querySelector<HTMLInputElement>('#waitlist-email');
  const errorEl = dialog.querySelector<HTMLElement>('[data-waitlist-error]');
  const successEl = dialog.querySelector<HTMLElement>('[data-waitlist-success]');
  const confirmedEmailEl = dialog.querySelector<HTMLElement>('[data-waitlist-confirmed-email]');

  const clearError = (): void => {
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
    emailInput?.removeAttribute('aria-invalid');
  };

  const resetDialogState = (): void => {
    clearError();
    if (form) {
      form.reset();
      form.hidden = false;
    }
    if (successEl) {
      successEl.hidden = true;
    }
  };

  const openDialog = (): void => {
    if (dialog.open) return;
    resetDialogState();
    dialog.showModal();
    emailInput?.focus();
  };

  openTriggers.forEach((trigger) => {
    trigger.addEventListener('click', openDialog);
  });

  closeTriggers.forEach((btn) => {
    btn.addEventListener('click', () => {
      dialog.close();
    });
  });

  // Backdrop click light-dismiss fallback for browsers without closedby="any"
  dialog.addEventListener('click', (event: MouseEvent) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  emailInput?.addEventListener('input', () => {
    if (errorEl && !errorEl.hidden) {
      clearError();
    }
  });

  form?.addEventListener('submit', (event: SubmitEvent) => {
    event.preventDefault();
    if (!emailInput) return;

    const value = emailInput.value.trim();
    if (!value || !emailInput.validity.valid || !EMAIL_PATTERN.test(value)) {
      if (errorEl) {
        errorEl.textContent = 'Please enter a valid email address.';
        errorEl.hidden = false;
      }
      emailInput.setAttribute('aria-invalid', 'true');
      emailInput.focus();
      return;
    }

    clearError();
    form.hidden = true;

    if (confirmedEmailEl) {
      confirmedEmailEl.textContent = `We've noted ${value} for Bowl Cloud preview updates.`;
    }
    if (successEl) {
      successEl.hidden = false;
      const doneBtn = successEl.querySelector<HTMLElement>('[data-waitlist-close]');
      doneBtn?.focus();
    }
  });
}
