// For contacts based on a real person: has that person agreed to romantic or
// sexual roleplay? Only "They've agreed" opens it up (and the games).
export function ConsentChoice({ character, onChange }) {
  const real = character.realPerson !== false
  const agreed = character.adultConsent === true
  const answered = typeof character.adultConsent === 'boolean' || character.realPerson === false
  const pick = (patch) => onChange({ ...patch })
  return (
    <div className={`consent ${answered ? '' : 'open'}`} data-testid="consent">
      <p className="consent-q">
        {character.name || 'This person'} looks like a real person. Have they agreed to romantic or sexual roleplay with you?
      </p>
      <div className="consent-opts">
        <button type="button" className={real && agreed ? 'on' : ''} onClick={() => pick({ realPerson: true, adultConsent: true })} data-testid="consent-yes">
          They&apos;ve agreed
        </button>
        <button type="button" className={real && answered && !agreed ? 'on' : ''} onClick={() => pick({ realPerson: true, adultConsent: false })} data-testid="consent-no">
          No / not sure
        </button>
        <button type="button" className={!real ? 'on' : ''} onClick={() => pick({ realPerson: false, adultConsent: undefined })} data-testid="consent-fictional">
          Not a real person
        </button>
      </div>
      <small>
        {!real
          ? 'Treated like any fictional character.'
          : agreed
            ? 'No restrictions, and satisfaction games are on.'
            : 'Kept non-sexual, no satisfaction games.'}
      </small>
    </div>
  )
}
