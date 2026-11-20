#pragma once
#include <gmpxx.h>
#include <mpfr.h>
#include <algorithm>
#include <optional>
#include <stdexcept>
#include <string>

struct Invalid : std::runtime_error { using std::runtime_error::runtime_error; };
struct Uncertain : std::runtime_error { using std::runtime_error::runtime_error; };
inline mpfr_prec_t precision = 384;

class Bound {
 public:
  mpfr_t value;
  Bound() { mpfr_init2(value, precision); mpfr_set_zero(value, 1); }
  Bound(const Bound& other) : Bound() { mpfr_set(value, other.value, MPFR_RNDN); }
  Bound(Bound&& other) noexcept : Bound() { mpfr_swap(value, other.value); }
  Bound& operator=(Bound other) { mpfr_swap(value, other.value); return *this; }
  ~Bound() { mpfr_clear(value); }
};

struct Number {
  Bound lo, hi;
  std::optional<mpq_class> exact;
  Number() = default;
  Number(long value) : Number(mpq_class(value)) {}
  explicit Number(mpq_class value) : exact(std::move(value)) {
    mpfr_set_q(lo.value, exact->get_mpq_t(), MPFR_RNDD);
    mpfr_set_q(hi.value, exact->get_mpq_t(), MPFR_RNDU);
    if (mpz_sizeinbase(exact->get_num_mpz_t(), 2) > 8192 ||
        mpz_sizeinbase(exact->get_den_mpz_t(), 2) > 8192) exact.reset();
  }
};

inline Number checked(Number number) {
  if (!mpfr_number_p(number.lo.value) || !mpfr_number_p(number.hi.value)) {
    throw Uncertain("numeric_range");
  }
  return number;
}

inline Number decimal(std::string value) {
  auto point = value.find('.');
  mpz_class divisor = 1;
  if (point != std::string::npos) {
    mpz_ui_pow_ui(divisor.get_mpz_t(), 10, value.size() - point - 1);
    value.erase(point, 1);
  }
  if (value.starts_with('+')) value.erase(0, 1);
  mpq_class ratio(mpz_class(value, 10), divisor);
  ratio.canonicalize();
  return Number(std::move(ratio));
}

inline Number rational(const std::string& value) {
  const auto slash = value.find('/');
  if (slash == std::string::npos) return decimal(value);
  const auto start = value.starts_with('+') ? 1 : 0;
  const mpz_class denominator(value.substr(slash + 1), 10);
  if (denominator <= 0) throw Invalid("invalid_fraction");
  mpq_class ratio(mpz_class(value.substr(start, slash - start), 10), denominator);
  ratio.canonicalize();
  return Number(std::move(ratio));
}

inline Number operator+(const Number& a, const Number& b) {
  if (a.exact && b.exact) return Number(mpq_class(*a.exact + *b.exact));
  Number r;
  mpfr_add(r.lo.value, a.lo.value, b.lo.value, MPFR_RNDD);
  mpfr_add(r.hi.value, a.hi.value, b.hi.value, MPFR_RNDU);
  return checked(std::move(r));
}

inline Number operator-(const Number& a, const Number& b) {
  if (a.exact && b.exact) return Number(mpq_class(*a.exact - *b.exact));
  Number r;
  mpfr_sub(r.lo.value, a.lo.value, b.hi.value, MPFR_RNDD);
  mpfr_sub(r.hi.value, a.hi.value, b.lo.value, MPFR_RNDU);
  return checked(std::move(r));
}

inline Number operator-(const Number& a) { return Number(0) - a; }

inline Number product_bounds(const Number& a, const Number& b, bool divide) {
  Number r;
  Bound lower, upper;
  bool first = true;
  const auto operation = divide ? mpfr_div : mpfr_mul;
  for (const Bound* x : {&a.lo, &a.hi}) {
    for (const Bound* y : {&b.lo, &b.hi}) {
      operation(lower.value, x->value, y->value, MPFR_RNDD);
      operation(upper.value, x->value, y->value, MPFR_RNDU);
      if (first || mpfr_less_p(lower.value, r.lo.value)) r.lo = lower;
      if (first || mpfr_greater_p(upper.value, r.hi.value)) r.hi = upper;
      first = false;
    }
  }
  return checked(std::move(r));
}

inline Number operator*(const Number& a, const Number& b) {
  if (a.exact && b.exact) return Number(mpq_class(*a.exact * *b.exact));
  return product_bounds(a, b, false);
}

inline Number operator/(const Number& a, const Number& b) {
  if (mpfr_zero_p(b.lo.value) && mpfr_zero_p(b.hi.value)) throw Invalid("degenerate");
  if (a.exact && b.exact) return Number(mpq_class(*a.exact / *b.exact));
  if (mpfr_sgn(b.lo.value) <= 0 && mpfr_sgn(b.hi.value) >= 0) {
    throw Uncertain("zero_denominator");
  }
  return product_bounds(a, b, true);
}

inline int sign(const Number& a) {
  if (a.exact) return mpq_sgn(a.exact->get_mpq_t());
  if (mpfr_sgn(a.lo.value) > 0) return 1;
  if (mpfr_sgn(a.hi.value) < 0) return -1;
  if (mpfr_zero_p(a.lo.value) && mpfr_zero_p(a.hi.value)) return 0;
  throw Uncertain("zero_comparison");
}

inline Number abs(const Number& a) {
  if (mpfr_sgn(a.lo.value) >= 0) return a;
  if (mpfr_sgn(a.hi.value) <= 0) return -a;
  Number r;
  mpfr_neg(r.hi.value, a.lo.value, MPFR_RNDU);
  if (mpfr_less_p(r.hi.value, a.hi.value)) r.hi = a.hi;
  return r;
}

inline Number square(const Number& a) {
  const Number magnitude = abs(a);
  return magnitude * magnitude;
}

inline Number root(const Number& a) {
  if (mpfr_sgn(a.hi.value) < 0) throw Invalid("negative_root");
  if (a.exact && mpz_perfect_square_p(a.exact->get_num_mpz_t()) &&
      mpz_perfect_square_p(a.exact->get_den_mpz_t())) {
    mpz_class numerator, denominator;
    mpz_sqrt(numerator.get_mpz_t(), a.exact->get_num_mpz_t());
    mpz_sqrt(denominator.get_mpz_t(), a.exact->get_den_mpz_t());
    return Number(mpq_class(numerator, denominator));
  }
  Number r;
  if (mpfr_sgn(a.lo.value) > 0) mpfr_sqrt(r.lo.value, a.lo.value, MPFR_RNDD);
  mpfr_sqrt(r.hi.value, a.hi.value, MPFR_RNDU);
  return r;
}

inline std::string display(const Number& a) {
  if (!mpfr_number_p(a.lo.value) || !mpfr_number_p(a.hi.value)) {
    throw Uncertain("numeric_range");
  }
  Bound middle, width, relative;
  mpfr_add(middle.value, a.lo.value, a.hi.value, MPFR_RNDN);
  mpfr_div_2ui(middle.value, middle.value, 1, MPFR_RNDN);
  mpfr_sub(width.value, a.hi.value, a.lo.value, MPFR_RNDU);
  mpfr_abs(relative.value, middle.value, MPFR_RNDD);
  mpfr_add_ui(relative.value, relative.value, 1, MPFR_RNDD);
  mpfr_div(width.value, width.value, relative.value, MPFR_RNDU);
  if (!mpfr_number_p(middle.value) || !mpfr_number_p(width.value) || mpfr_cmp_ui_2exp(width.value, 1, -70) > 0) {
    throw Uncertain("preview_precision");
  }
  char buffer[96];
  mpfr_snprintf(buffer, sizeof(buffer), "%.24Rg", middle.value);
  return '"' + std::string(buffer) + '"';
}
