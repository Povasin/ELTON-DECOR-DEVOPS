(() => {
  const demoCode = '246810';
  const byId = (id) => document.getElementById(id);
  const params = new URLSearchParams(window.location.search);
  const isRegistration = params.get('mode') === 'register';
  const returnToCheckout = params.get('next') === 'checkout';

  const phoneStep = byId('login-phone-step');
  const codeStep = byId('login-code-step');
  const customerName = byId('registration-name');
  const phone = byId('login-phone');
  const code = byId('login-code');
  const nameError = byId('registration-name-error');
  const phoneError = byId('login-phone-error');
  const codeError = byId('login-code-error');
  const codeHint = byId('login-code-hint');
  const title = byId('login-title');
  const description = byId('login-description');
  const alternatives = byId('login-alternatives');
  const providerStatus = byId('login-provider-status');
  const accountPrompt = byId('login-account-prompt');
  const initialTitle = isRegistration ? 'Регистрация' : title.textContent;
  const initialDescription = '';
  description.hidden = true;

  if (isRegistration) {
    document.title = 'Регистрация | ELTON & DECOR';
    title.textContent = initialTitle;
    description.textContent = initialDescription;
    byId('registration-name-field').hidden = false;
    customerName.required = true;
    codeStep.querySelector('button[type="submit"]').textContent = 'Зарегистрироваться';
    byId('login-alternatives-title').textContent = 'или зарегистрируйтесь через';
    byId('login-account-question').textContent = 'Уже есть аккаунт?';
    const accountLink = byId('login-account-link');
    accountLink.textContent = 'Войдите';
    accountLink.href = 'login.html';
  }

  if (returnToCheckout) {
    const accountLink = byId('login-account-link');
    accountLink.href = isRegistration ? 'login.html?next=checkout' : 'login.html?mode=register&next=checkout';
    const back = byId('login-back');
    back.href = 'index.html#cart';
    back.lastChild.textContent = ' В корзину';
  }

  document.querySelectorAll('.login-provider').forEach((button) => {
    const provider = button.dataset.provider;
    if (isRegistration) {
      button.setAttribute('aria-label', `Зарегистрироваться через ${provider}`);
    }
    button.addEventListener('click', () => {
      providerStatus.textContent = isRegistration
        ? `Регистрация через ${provider} недоступна в демо`
        : `Вход через ${provider} недоступен в демо`;
    });
    button.disabled = false;
  });

  function formatPhone(value) {
    const trimmed = value.trim();
    if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;

    const digits = trimmed.replace(/\D/g, '');
    const hasCountryCode = digits.length === 11 && /^[78]/.test(digits);
    if (trimmed.startsWith('+') && !/^\+7/.test(trimmed)) return null;

    const localNumber = hasCountryCode ? digits.slice(1) : digits;
    if (localNumber.length !== 10 || (trimmed.startsWith('+') && !hasCountryCode)) return null;

    return `+7 (${localNumber.slice(0, 3)}) ${localNumber.slice(3, 6)}-${localNumber.slice(6, 8)}-${localNumber.slice(8)}`;
  }

  function focusInput(input, fromPointer) {
    input.toggleAttribute('data-pointer-focus', fromPointer);
    input.focus();
  }

  function showError(input, error, message, fromPointer) {
    error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    focusInput(input, fromPointer);
  }

  function clearError(input, error) {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  [customerName, phone, code].forEach((input) => {
    input.addEventListener('pointerdown', () => input.setAttribute('data-pointer-focus', ''));
    input.addEventListener('blur', () => input.removeAttribute('data-pointer-focus'));
  });

  let submitFromPointer = false;
  document.querySelectorAll('.login-step button[type="submit"]').forEach((button) => {
    button.addEventListener('click', (event) => {
      submitFromPointer = event.detail > 0;
    });
  });

  function takePointerSubmit() {
    const fromPointer = submitFromPointer;
    submitFromPointer = false;
    return fromPointer;
  }

  customerName.addEventListener('input', () => clearError(customerName, nameError));
  phone.addEventListener('input', () => clearError(phone, phoneError));
  code.addEventListener('input', () => clearError(code, codeError));

  phoneStep.addEventListener('submit', (event) => {
    event.preventDefault();
    const fromPointer = takePointerSubmit();
    if (isRegistration && !customerName.value.trim()) {
      showError(customerName, nameError, 'Введите имя', fromPointer);
      return;
    }

    const formattedPhone = formatPhone(phone.value);
    if (!formattedPhone) {
      showError(phone, phoneError, 'Введите номер в формате +7 (900) 000-00-00', fromPointer);
      return;
    }

    phone.value = formattedPhone;
    phoneStep.hidden = true;
    codeStep.hidden = false;
    alternatives.hidden = true;
    accountPrompt.hidden = true;
    providerStatus.textContent = '';
    title.textContent = 'Введите код';
    description.textContent = `Подтвердите номер ${formattedPhone}`;
    description.hidden = false;
    codeHint.textContent = `Код для демо: ${demoCode}`;
    focusInput(code, fromPointer);
  });

  byId('login-edit').addEventListener('click', (event) => {
    code.value = '';
    clearError(code, codeError);
    codeHint.textContent = '';
    codeStep.hidden = true;
    phoneStep.hidden = false;
    alternatives.hidden = false;
    accountPrompt.hidden = false;
    title.textContent = initialTitle;
    description.textContent = initialDescription;
    description.hidden = true;
    focusInput(phone, event.detail > 0);
  });

  byId('login-resend').addEventListener('click', (event) => {
    code.value = '';
    clearError(code, codeError);
    codeHint.textContent = `Код для демо остаётся прежним: ${demoCode}`;
    focusInput(code, event.detail > 0);
  });

  codeStep.addEventListener('submit', (event) => {
    event.preventDefault();
    const fromPointer = takePointerSubmit();
    const enteredCode = code.value.trim();
    if (!/^\d{6}$/.test(enteredCode)) {
      showError(code, codeError, 'Введите 6 цифр', fromPointer);
      return;
    }
    if (enteredCode !== demoCode) {
      showError(code, codeError, 'Неверный код. Проверьте его или запросите снова', fromPointer);
      return;
    }

    const existing = window.demoAccount.read();
    const session = existing?.phone === phone.value
      ? existing
      : { phone: phone.value, name: '', orderChanges: {} };
    if (isRegistration) session.name = customerName.value.trim();
    if (!window.demoAccount.save(session)) {
      showError(code, codeError, 'Разрешите браузеру сохранять данные вкладки и попробуйте снова', fromPointer);
      return;
    }

    customerName.value = '';
    phone.value = '';
    code.value = '';
    window.location.replace(returnToCheckout ? 'index.html#checkout' : 'account.html');
  });

  document.querySelectorAll('.login-step :disabled').forEach((control) => {
    if (control === customerName && !isRegistration) return;
    control.disabled = false;
  });
})();
