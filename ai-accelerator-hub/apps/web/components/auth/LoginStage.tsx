'use client';
/**
 * Login-only layout (docs/specs/FRONT_LOGIN_REDESIGN_SPEC.md §2, login page). Ink-and-gold stage with the Hub headline,
 * the sign-in card and the learner path. Theme follows the saved setting through the existing CSS variables.
 * Other auth pages keep AuthCard.
 */
import Link from 'next/link';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';
import { useT } from '@/components/i18n/I18nProvider';
import { LoginWorld } from './LoginWorld';

export function LoginStage({ children }: { children: React.ReactNode }) {
  const t = useT();
  const path = [t('Learn'), t('Build'), t('Improve'), t('Show your proof')];
  return (
    <div className="login-page">
      <header className="login-top">
        <Link href="/" className="login-brand">
          <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 4 21h8z" fill="#3878F6" /><path d="M12 4l8 17h-8z" fill="#8658E8" /><circle cx="12" cy="3.6" r="2.2" fill="#E8B94F" /></svg>
          <span><b>{t('AI Accelerator Hub')}</b><small>{t('Learn · Build · Prove')}</small></span>
        </Link>
        <LanguageSwitcher />
      </header>
      <main className="login-main">
        <section className="login-stage" aria-labelledby="pageTitle">
          <LoginWorld />
          <p className="login-eyebrow">{t('Your next build starts here')}</p>
          <h1 id="pageTitle" className="login-h1">{t('Pick up where your proof begins.')}</h1>
          <p className="login-intro">{t('Sign in to continue your learning path, get feedback and keep your project moving.')}</p>
          <div className="login-card">{children}</div>
          <ol className="login-path" aria-label={t('The learner journey')}>
            {path.map((p, i) => <li key={i}><span className="login-dot" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><b>{p}</b></li>)}
          </ol>
        </section>
      </main>
    </div>
  );
}
