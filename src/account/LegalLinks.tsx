import { PRIVACY, TERMS } from './legal'

const A = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand hover:underline">{children}</a>
)

/** Real static /privacy/ and /terms/ pages (not hash routes). */
export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <p className={className} data-testid="legal-links">
      <A href={PRIVACY}>Privacy Policy</A>
      <span aria-hidden className="text-mute"> · </span>
      <A href={TERMS}>Terms of Service</A>
    </p>
  )
}

/** Under the sign in and create account forms */
export function LegalNote({ signup }: { signup: boolean }) {
  return (
    <p className="mt-4 text-center text-[12px] leading-snug text-mute" data-testid="legal-note">
      {signup ? 'By creating an account you agree to the ' : 'See the '}
      <A href={PRIVACY}>Privacy Policy</A>
      {signup ? ' and ' : ' and '}
      <A href={TERMS}>Terms of Service</A>.
    </p>
  )
}
