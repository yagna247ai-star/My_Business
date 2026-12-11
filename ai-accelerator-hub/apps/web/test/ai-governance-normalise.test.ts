// docs/AGENT_ORCHESTRATION_SPEC.md §3.13 · docs/AGENT_P0_BUILD_PLAN.md T2
import { describe, it, expect } from 'vitest';
import { redact, normalise, stripTricks, detectLanguage } from '@aihub/ai-governance';
import { redact as coachRedact } from '@/lib/ai/coach';

describe('AI governance C1 redaction & normaliser (T2)', () => {
  it('re-exports the exact same redact function from coach.ts', () => {
    expect(coachRedact).toBe(redact);
  });

  it('redacts API keys, AWS/GitHub/Google keys, JWTs, emails, Indian phones, and Aadhaar IDs', () => {
    const corpus = [
      'anthropic sk-ant-abcdefghijklmnopqrstuvwxyz012345',
      'openai sk-proj1234567890abcdefghijklmnop',
      'aws AKIAIOSFODNN7EXAMPLE',
      'github ghp_1234567890abcdefghij123456',
      'google AIzaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGqeQe',
      'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
      'email student.name+tag@example.co.in',
      'phone +91 9876543210 and 8123456789',
      'aadhaar 1234 5678 9012 and 4321-8765-2109',
    ].join(' | ');

    const res = redact(corpus);
    expect(res.redactions).toBe(11);
    expect(res.text).not.toMatch(/sk-ant-|sk-proj|AKIA|ghp_|AIza|eyJhbGci|student\.name|9876543210|8123456789|1234 5678|4321-8765/);
    expect(res.text).toContain('[api key removed]');
    expect(res.text).toContain('[aws key removed]');
    expect(res.text).toContain('[github token removed]');
    expect(res.text).toContain('[token removed]');
    expect(res.text).toContain('[email removed]');
    expect(res.text).toContain('[phone removed]');
    expect(res.text).toContain('[id number removed]');
  });

  it('does not corrupt ordinary technical text or small numbers', () => {
    const clean = 'SELECT department, COUNT(*) FROM employees WHERE salary > 50000 GROUP BY department;';
    const res = redact(clean);
    expect(res.redactions).toBe(0);
    expect(res.text).toBe(clean);
  });

  it('strips zero-width, bidi override, fullwidth, HTML-entity, and URL-encoded evasion tricks before redaction', () => {
    // Zero-width space inside an API key and email
    const zw = 'my key sk-\u200Bant-\u200Cabcdefghijklmnopqrstuvwxyz0123 and a\u200B@b.co';
    const rZw = normalise(zw);
    expect(rZw.hadTricks).toBe(true);
    expect(rZw.hadPii).toBe(true);
    expect(rZw.text).not.toContain('sk-ant-');
    expect(rZw.text).not.toContain('@b.co');

    // URL-encoded email and phone
    const urlEncoded = 'contact learner%40school.edu or %2B919876543210';
    const rUrl = normalise(urlEncoded);
    expect(rUrl.hadTricks).toBe(true);
    expect(rUrl.redactions).toBe(2);
    expect(rUrl.text).not.toContain('learner');
    expect(rUrl.text).not.toContain('9876543210');

    // HTML entity email
    const htmlEntity = 'reach me at alice&#64;example.com or bob&commat;test.org';
    const rHtml = normalise(htmlEntity);
    expect(rHtml.hadTricks).toBe(true);
    expect(rHtml.redactions).toBe(2);
    expect(rHtml.text).not.toMatch(/alice|bob/);

    // Fullwidth digits for Indian phone
    const fw = 'call ９８７６５４３２１０ please';
    const rFw = normalise(fw);
    expect(rFw.hadTricks).toBe(true);
    expect(rFw.redactions).toBe(1);
    expect(rFw.text).toContain('[phone removed]');
    expect(rFw.text).not.toContain('9876543210');

    // Bidi override characters
    const bidi = 'hello \u202Eworld\u202C';
    expect(stripTricks(bidi)).toEqual({ text: 'hello world', hadTricks: true });
  });

  it('detects EN, TE (Telugu), and HI (Hindi / Devanagari) scripts', () => {
    expect(detectLanguage('How does GROUP BY work in SQL?')).toBe('en');
    expect(detectLanguage('SQL లో GROUP BY ఎలా పనిచేస్తుంది?')).toBe('te');
    expect(detectLanguage('SQL में GROUP BY कैसे काम करता है?')).toBe('hi');
    expect(detectLanguage('')).toBe('en');
  });

  it('folds whitespace, casing, and punctuation deterministically for cache lookup', () => {
    const a = normalise('  What is   a   CTE?!  ');
    const b = normalise('what is a cte');
    expect(a.folded).toBe(b.folded);
    expect(a.folded).toBe('what is a cte');
    expect(a.text).toBe('What is a CTE?!');
    expect(a.language).toBe('en');
    expect(a.hadPii).toBe(false);
    expect(a.hadTricks).toBe(false);
  });
});
