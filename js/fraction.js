/*
 * Exact rational arithmetic on BigInt numerators/denominators.
 * Every tableau entry is a Rational, so pivots never accumulate floating-point error
 * and a student's answer can be compared with the key by exact equality.
 *
 * Exposes DS.Rational on the global object (works in browsers, including file://, and in jsc).
 */
(function (DS) {
  'use strict';

  function absBig(a) { return a < 0n ? -a : a; }

  function gcdBig(a, b) {
    a = absBig(a);
    b = absBig(b);
    while (b !== 0n) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  class Rational {
    constructor(num, den) {
      let n = BigInt(num);
      let d = den === undefined ? 1n : BigInt(den);
      if (d === 0n) throw new RangeError('Rational: zero denominator');
      if (d < 0n) { n = -n; d = -d; }
      const g = gcdBig(n, d); // gcd(0, d) = d, so 0 is stored as 0/1
      this.num = n / g;
      this.den = d / g;
      Object.freeze(this);
    }

    /** Integer, Rational, or numeric string -> Rational. */
    static of(x) {
      if (x instanceof Rational) return x;
      if (typeof x === 'bigint') return new Rational(x);
      if (typeof x === 'number') {
        if (Number.isInteger(x)) return new Rational(BigInt(x));
        const r = Rational.parse(String(x));
        if (r) return r;
        throw new RangeError('Rational.of: cannot convert ' + x);
      }
      if (typeof x === 'string') {
        const r = Rational.parse(x);
        if (r) return r;
      }
      throw new TypeError('Rational.of: cannot convert ' + String(x));
    }

    /**
     * Parse "3", "-3/4", "1.25", ".75", "−2" (Unicode minus) -> Rational, or null if invalid.
     */
    static parse(input) {
      if (typeof input !== 'string') return null;
      const s = input.replace(/[−‒–—]/g, '-').replace(/\s+/g, '');
      if (s === '') return null;
      let m = s.match(/^([+-]?)(\d+)$/);
      if (m) return new Rational((m[1] === '-' ? -1n : 1n) * BigInt(m[2]));
      m = s.match(/^([+-]?)(\d+)\/([+-]?)(\d+)$/);
      if (m) {
        const d = BigInt(m[4]);
        if (d === 0n) return null;
        const sign = (m[1] === '-' ? -1n : 1n) * (m[3] === '-' ? -1n : 1n);
        return new Rational(sign * BigInt(m[2]), d);
      }
      m = s.match(/^([+-]?)(\d*)\.(\d*)$/);
      if (m && (m[2] + m[3]).length > 0) {
        const digits = BigInt((m[2] || '0') + m[3]);
        const den = 10n ** BigInt(m[3].length);
        return new Rational((m[1] === '-' ? -1n : 1n) * digits, den);
      }
      return null;
    }

    add(o) { o = Rational.of(o); return new Rational(this.num * o.den + o.num * this.den, this.den * o.den); }
    sub(o) { o = Rational.of(o); return new Rational(this.num * o.den - o.num * this.den, this.den * o.den); }
    mul(o) { o = Rational.of(o); return new Rational(this.num * o.num, this.den * o.den); }
    div(o) {
      o = Rational.of(o);
      if (o.num === 0n) throw new RangeError('Rational: division by zero');
      return new Rational(this.num * o.den, this.den * o.num);
    }
    neg() { return new Rational(-this.num, this.den); }
    abs() { return this.num < 0n ? this.neg() : this; }

    sign() { return this.num > 0n ? 1 : (this.num < 0n ? -1 : 0); }
    isZero() { return this.num === 0n; }
    isNeg() { return this.num < 0n; }
    isPos() { return this.num > 0n; }
    isInteger() { return this.den === 1n; }

    cmp(o) {
      o = Rational.of(o);
      const diff = this.num * o.den - o.num * this.den;
      return diff > 0n ? 1 : (diff < 0n ? -1 : 0);
    }
    eq(o) { o = Rational.of(o); return this.num === o.num && this.den === o.den; }
    lt(o) { return this.cmp(o) < 0; }
    le(o) { return this.cmp(o) <= 0; }
    gt(o) { return this.cmp(o) > 0; }
    ge(o) { return this.cmp(o) >= 0; }

    /** True when the decimal expansion terminates (denominator has only the prime factors 2 and 5). */
    isTerminating() {
      let d = this.den;
      while (d % 2n === 0n) d /= 2n;
      while (d % 5n === 0n) d /= 5n;
      return d === 1n;
    }

    /** Exact decimal string ("-37.5"), or null when the expansion does not terminate. */
    toDecimalString() {
      if (!this.isTerminating()) return null;
      let d = this.den;
      let k = 0;
      let scaled = absBig(this.num);
      while (d !== 1n) {
        if (d % 10n === 0n) { d /= 10n; }
        else if (d % 2n === 0n) { d /= 2n; scaled *= 5n; }
        else { d /= 5n; scaled *= 2n; }
        k += 1;
      }
      let digits = scaled.toString();
      if (k > 0) {
        digits = digits.padStart(k + 1, '0');
        digits = digits.slice(0, digits.length - k) + '.' + digits.slice(digits.length - k);
      }
      return (this.num < 0n ? '-' : '') + digits;
    }

    toNumber() { return Number(this.num) / Number(this.den); }

    /** ASCII form: "-165/2", "3". */
    toString() { return this.den === 1n ? this.num.toString() : this.num.toString() + '/' + this.den.toString(); }
  }

  Rational.ZERO = new Rational(0n);
  Rational.ONE = new Rational(1n);
  Rational.gcd = gcdBig;

  DS.Rational = Rational;
})(globalThis.DS = globalThis.DS || {});
