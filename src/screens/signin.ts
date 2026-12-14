import { auth, onAuthStateChanged, signInLocal } from '../lib/localAuth';
import { ensureUserAndPersonalSpace, loadDemoWorkspace } from '../lib/localService';
import { el, promptDialog } from '../lib/ui';

export function mountSignIn() {
  const email = document.querySelector<HTMLInputElement>('#email');
  const password = document.querySelector<HTMLInputElement>('#password');
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')];
  const googleBtn = buttons.find((b) => b.textContent?.includes('Continue with Google'));
  const signInBtn = buttons.find((b) => b.textContent?.trim() === 'Sign in');
  const createOrJoinLink = [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) =>
    a.textContent?.includes('Create or join')
  );

  if (email) email.autocomplete = 'email';
  if (password) password.autocomplete = 'current-password';

  // Keep Google button cleanly repurposed or hidden in local mode while preserving card rhythm
  if (googleBtn) {
    googleBtn.textContent = 'Explore Design Demo workspace';
    googleBtn.style.background = '#FFF8EC';
    googleBtn.type = 'button';
  }

  const orDivider = googleBtn?.nextElementSibling as HTMLElement | null;
  if (orDivider && orDivider.textContent?.includes('or use your email')) {
    orDivider.textContent = 'or sign in with your account';
  }

  const statusEl = el('p', { id: 'progress-login-status', class: 'p-signin-status', role: 'status' });
  const createBtn = el(
    'button',
    {
      type: 'button',
      'data-progress-signup': '',
      class: 'p-signin-secondary',
    },
    'Create local account'
  );

  if (signInBtn) {
    signInBtn.type = 'button';
    signInBtn.after(createBtn, statusEl);
  }

  const params = new URLSearchParams(location.search);
  const inviteCode = params.get('invite');
  const nextPath = params.get('next');

  let pendingDemoLoad = false;

  const setBusy = (busy: boolean, msg = '') => {
    if (signInBtn) signInBtn.disabled = busy;
    createBtn.disabled = busy;
    if (googleBtn) googleBtn.disabled = busy;
    statusEl.textContent = msg;
    statusEl.style.color = '#1B1B2F';
  };

  const runAuth = async (create = false) => {
    const mail = email?.value.trim() || '';
    const pass = password?.value || '';
    if (!mail || !pass) {
      statusEl.textContent = 'Enter your email and a password of at least 8 characters.';
      statusEl.style.color = '#C81E4A';
      return;
    }
    setBusy(true, create ? 'Creating local account…' : 'Signing in…');
    try {
      await signInLocal(mail, pass, create);
      sessionStorage.clear();
    } catch (err) {
      setBusy(false);
      statusEl.textContent = err instanceof Error ? err.message : 'Unable to sign in.';
      statusEl.style.color = '#C81E4A';
    }
  };

  signInBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    void runAuth(false);
  });

  createBtn.addEventListener('click', (e) => {
    e.preventDefault();
    void runAuth(true);
  });

  password?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runAuth(false);
    }
  });

  googleBtn?.addEventListener('click', async () => {
    setBusy(true, 'Preparing Progress Design Demo workspace…');
    pendingDemoLoad = true;
    const guestId = Math.random().toString(36).slice(2, 8);
    const demoMail = email?.value.trim() || `visitor-${guestId}@progress.local`;
    const demoPass = password?.value && password.value.length >= 8 ? password.value : `demo-pass-${guestId}`;
    try {
      try {
        await signInLocal(demoMail, demoPass, true);
      } catch {
        await signInLocal(demoMail, demoPass, false);
      }
    } catch (err) {
      pendingDemoLoad = false;
      setBusy(false);
      statusEl.textContent = err instanceof Error ? err.message : 'Could not open demo workspace.';
      statusEl.style.color = '#C81E4A';
    }
  });

  createOrJoinLink?.addEventListener('click', (e) => {
    e.preventDefault();
    promptDialog({
      title: 'Create account & join workspace',
      submitLabel: 'Create & join',
      fields: [
        { name: 'email', label: 'Email', placeholder: 'you@team.com' },
        { name: 'password', label: 'Password (min 8 chars)', placeholder: 'At least 8 characters' },
        { name: 'invite', label: 'Team invite code (optional)', value: inviteCode || '', placeholder: 'Paste invite code if you have one' },
      ],
      onSubmit: async (vals, close) => {
        if (!vals.email.trim() || vals.password.length < 8) {
          throw new Error('Enter a valid email and a password of at least 8 characters.');
        }
        await signInLocal(vals.email.trim(), vals.password, true);
        close();
        if (vals.invite.trim()) {
          location.replace(`/teams.html?invite=${encodeURIComponent(vals.invite.trim())}`);
        }
      },
    });
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) return;
    try {
      await ensureUserAndPersonalSpace(user);
      if (pendingDemoLoad) {
        const { spaceId } = await loadDemoWorkspace();
        location.replace(`/home.html?space=${encodeURIComponent(spaceId)}`);
        return;
      }
      if (inviteCode) {
        location.replace(`/teams.html?invite=${encodeURIComponent(inviteCode)}`);
        return;
      }
      if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
        location.replace(nextPath);
        return;
      }
      location.replace('/home.html');
    } catch (err) {
      setBusy(false);
      statusEl.textContent = err instanceof Error ? err.message : 'Unable to load account.';
      statusEl.style.color = '#C81E4A';
    }
  });
}
