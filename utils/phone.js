// Phone numbers are stored in E.164 form ("+919876543210") so one number can only own one account,
// whatever formatting the user typed.
const clean = (s) => String(s ?? '').replace(/[\s\-().]/g, '');

// normalizePhone("+91 98765-43210")            -> "+919876543210"
// normalizePhone("09876543210", "+91")         -> "+919876543210"  (leading zeros dropped)
// normalizePhone("0044 7911 123456")           -> "+447911123456"
// Returns null when the value is not a plausible international number.
function normalizePhone(phone, countryCode) {
  let p = clean(phone);
  if (!p) return null;
  if (p.startsWith('00')) p = `+${p.slice(2)}`;

  if (!p.startsWith('+')) {
    let cc = clean(countryCode);
    if (!cc) return null;
    if (cc.startsWith('00')) cc = cc.slice(2);
    if (!cc.startsWith('+')) cc = `+${cc}`;
    p = cc + p.replace(/^0+/, '');
  }
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}

module.exports = { normalizePhone };
