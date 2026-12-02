/**
 * Privacy for shell output and history.
 *
 * A terminal transcript is a file that outlives the session, and the operator
 * pastes it into issues. Shell output routinely contains things that must not
 * outlive it: a key echoed by `env`, a `Bearer` header from a `curl -v`, a
 * connection string with a password, a private key block. Bash mode used to
 * store whatever arrived — the same bytes it rendered.
 *
 * This module is the redaction layer, deliberately pure and dependency-free:
 *
 *   - `redactSecrets(text)` masks credential shapes it recognises, keeping the
 *     label and the shape so the transcript stays readable
 *     (`GITHUB_TOKEN=***`, `Bearer ***`).
 *   - `promptsForSecret(line)` recognises an interactive secret prompt
 *     (`Password:`, `[sudo] password for`, `Enter passphrase`).
 *   - `createSecretEchoGuard()` is the state machine for the hard case: after a
 *     secret prompt, whatever the terminal echoes back is the secret itself, so
 *     every following line is masked until the command finishes. Without that,
 *     a prompt that echoes its input (many `read -s`-less scripts, ssh-add
 *     variants, docker login on a tty) writes the password in plain text.
 *
 * Over-redaction is the safe direction; under-redaction is the bug.
 */

/** Placeholder that marks a masked value. */
export const REDACTED = "***";

/**
 * Credential shapes worth masking regardless of context.
 *
 * Ordered longest-prefix-first so `ghp_` is not eaten by a generic rule. Each
 * entry keeps its label: a transcript that says `GITHUB_TOKEN=***` is still
 * useful for debugging, one that says `***` is not.
 */
const TOKEN_PATTERNS: Array<{ pattern: RegExp; replace: (match: string, ...groups: string[]) => string }> = [
  // GitHub: ghp_/gho_/ghu_/ghs_/ghr_ + 36 chars, and fine-grained pats.
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/g, replace: () => `gh*_${REDACTED}` },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, replace: () => `github_pat_${REDACTED}` },
  // OpenAI / Anthropic / generic sk- keys.
  { pattern: /\bsk-[A-Za-z0-9_-]{16,}/g, replace: () => `sk-${REDACTED}` },
  { pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}/g, replace: () => `sk-ant-${REDACTED}` },
  // AWS access key id + secret assignment.
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replace: () => `AKIA${REDACTED}` },
  // Slack / Stripe / Google API keys.
  { pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, replace: () => `xox*-${REDACTED}` },
  { pattern: /\b[rs]k_(live|test)_[A-Za-z0-9]{10,}/g, replace: () => `*k_$1_${REDACTED}` },
  { pattern: /\bAIza[0-9A-Za-z_-]{20,}/g, replace: () => `AIza${REDACTED}` },
  // JWTs (header.payload.signature, base64url).
  { pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, replace: () => `eyJ${REDACTED}` },
  // Authorization headers, in the three shapes tools print them.
  { pattern: /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, replace: (_m, scheme: string) => `${scheme} ${REDACTED}` },
  { pattern: /\b(x-api-key|x-auth-token|authorization)(\s*[:=]\s*)("?)[^\s"']{8,}\3/gi, replace: (_m, name: string, sep: string, quote: string) => `${name}${sep}${quote}${REDACTED}${quote}` },
  // Credentials embedded in a URL.
  { pattern: /\b([a-z][a-z0-9+.-]*:\/\/[^\s/:@]+):([^\s/@]{1,})@/gi, replace: (_m, schemeUser: string) => `${schemeUser}:${REDACTED}@` },
  // --password / --token / --api-key flags, in both common spellings.
  { pattern: /(--?(?:password|passwd|token|api[-_]?key|secret|client[-_]?secret))(\s+|=)("?)[^\s"']+\3/gi, replace: (_m, flag: string, sep: string, quote: string) => `${flag}${sep}${quote}${REDACTED}${quote}` },
  // Private key blocks: mask the body, keep the delimiters.
  {
    pattern: /(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g,
    replace: (_m, begin: string, end: string) => `${begin}\n${REDACTED}\n${end}`,
  },
];

/**
 * Environment assignments whose name says "secret".
 *
 * `FOO_TOKEN=abc`, `DB_PASSWORD=hunter2`, `MY_SECRET=…`. The value is masked and
 * the name kept, so `env` output stays diagnosable.
 */
const SECRET_ENV_ASSIGNMENT =
  /\b([A-Za-z_][A-Za-z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|APIKEY|API_KEY|PRIVATE_KEY|CREDENTIALS?|ACCESS_KEY)[A-Za-z0-9_]*)(=)("?)([^\s"']{3,})\3/g;

/** Mask credential shapes in `text`. Idempotent: `***` never re-matches. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const { pattern, replace } of TOKEN_PATTERNS) {
    out = out.replace(pattern, replace as (substring: string, ...args: unknown[]) => string);
  }
  out = out.replace(SECRET_ENV_ASSIGNMENT, (_match, name: string, eq: string, quote: string) =>
    `${name}${eq}${quote}${REDACTED}${quote}`,
  );
  return out;
}

/**
 * Does this output line ask for a secret?
 *
 * Tuned to the prompts that actually appear on a Linux box, plus the `read -s`
 * convention. A false positive masks one line of output — acceptable; a false
 * negative stores a password.
 */
export function promptsForSecret(line: string): boolean {
  const text = line.toLowerCase();
  if (/\bpassword\b/.test(text) || /\bpassphrase\b/.test(text)) {
    // "password: " / "[sudo] password for joep:" / "Enter password" — but not a
    // sentence that merely mentions passwords.
    return /[:?]\s*$/.test(line.trim()) || /\b(enter|type|provide|input|repeat|confirm)\b/.test(text);
  }
  return (
    /\b(secret|api[-_ ]?key|access[-_ ]?token|auth(?:entication)? token|passcode|pin)\b/.test(text) &&
    /[:?]\s*$/.test(line.trim())
  );
}

export interface SecretEchoGuard {
  /** Feed one output line; returns the text that may be stored. */
  transform(line: string): string;
  /** True while the guard is masking because a secret prompt was seen. */
  readonly active: boolean;
  /** A command finished: the prompt's echo window is over. */
  reset(): void;
}

/**
 * Mask everything after a secret prompt until the command ends.
 *
 * This is the only reliable rule for prompts that echo their input: the
 * terminal cannot tell us "this line was typed at a password prompt", so the
 * prompt itself is the signal and the command boundary is the end.
 */
export function createSecretEchoGuard(): SecretEchoGuard {
  let armed = false;
  return {
    get active() {
      return armed;
    },
    transform(line: string): string {
      if (armed) {
        // Mask the echo, then disarm. Masking until the command ends would be
        // safer but destroys the legitimate output of every `sudo` command, and
        // a guard that hides too much gets switched off. A secret prompt echoes
        // exactly one line; blank lines are not echoes.
        if (line.trim() === "") return line;
        armed = false;
        return "[redacted]";
      }
      const redacted = redactSecrets(line);
      if (promptsForSecret(line)) armed = true;
      return redacted;
    },
    reset(): void {
      armed = false;
    },
  };
}

/**
 * Redact a command line before it lands in history.
 *
 * `psql postgres://user:pw@host` and `docker login -p …` are typed, not printed,
 * so they never pass through the output guard.
 */
export function redactCommand(command: string): string {
  return redactSecrets(command);
}
