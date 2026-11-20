#include "number.hpp"
#include <iostream>
#include <map>
#include <variant>
#include <vector>

struct Vec {
  Number x, y;
  Vec operator+(const Vec& b) const { return {x + b.x, y + b.y}; }
  Vec operator-(const Vec& b) const { return {x - b.x, y - b.y}; }
  Vec operator*(const Number& s) const { return {x * s, y * s}; }
};

Number dot(const Vec& a, const Vec& b) { return a.x * b.x + a.y * b.y; }
Number cross(const Vec& a, const Vec& b) { return a.x * b.y - a.y * b.x; }
Number norm2(const Vec& a) { return square(a.x) + square(a.y); }
Number norm(const Vec& a) { return root(norm2(a)); }

struct Linear { char kind; Vec origin, direction; };
struct Circle { Vec center; Number radius2; std::optional<Vec> halfAxis; };
using Object = std::variant<Vec, Linear, Circle>;
struct Candidate { int branch; Vec point; };

Linear linear(char kind, const Vec& a, const Vec& b) {
  Vec d = b - a;
  if (sign(norm2(d)) == 0) throw Invalid("equal_points");
  return {kind, a, d};
}

Circle circle(const Vec& center, const Number& squared) {
  if (sign(squared) <= 0) throw Invalid("zero_radius");
  return {center, squared, std::nullopt};
}

bool accepts(const Linear& line, const Number& t) {
  if (line.kind == 'L') return true;
  if (sign(t) < 0) return false;
  return line.kind != 'S' || sign(t - Number(1)) <= 0;
}

bool accepts(const Circle& ring, const Vec& point) {
  return !ring.halfAxis || sign(cross(*ring.halfAxis, point - ring.center)) >= 0;
}

std::vector<Candidate> intersections(const Linear& a, const Linear& b) {
  Vec delta = b.origin - a.origin;
  Number determinant = cross(a.direction, b.direction);
  if (sign(determinant) == 0) {
    if (sign(cross(delta, a.direction)) != 0) throw Invalid("parallel");
    if (a.kind == 'L' || b.kind == 'L') throw Invalid("coincident");
    const Number length = norm2(a.direction);
    const Number start = dot(delta, a.direction) / length;
    const Number scale = dot(b.direction, a.direction) / length;
    std::optional<Number> lower, upper;
    if (sign(scale) > 0) {
      lower = start;
      if (b.kind == 'S') upper = start + scale;
    } else {
      upper = start;
      if (b.kind == 'S') lower = start + scale;
    }
    if (!lower || sign(*lower) < 0) lower = Number(0);
    if (a.kind == 'S' && (!upper || sign(*upper - Number(1)) > 0)) upper = Number(1);
    if (!upper) throw Invalid("coincident");
    const int ordering = sign(*upper - *lower);
    if (ordering < 0) throw Invalid("no_intersection");
    if (ordering > 0) throw Invalid("coincident");
    return {{0, a.origin + a.direction * *lower}};
  }
  Number t = cross(delta, b.direction) / determinant;
  Number u = cross(delta, a.direction) / determinant;
  if (!accepts(a, t) || !accepts(b, u)) throw Invalid("outside_domain");
  return {{0, a.origin + a.direction * t}};
}

std::vector<Candidate> intersections(const Linear& a, const Circle& b) {
  Vec offset = a.origin - b.center;
  Number length = norm2(a.direction);
  Number projection = dot(a.direction, offset);
  Number discriminant = square(projection) - length * (norm2(offset) - b.radius2);
  int mode = sign(discriminant);
  if (mode < 0) throw Invalid("no_intersection");
  Number delta = root(discriminant);
  std::vector<Candidate> result;
  for (int branch = 0; branch <= (mode > 0 ? 1 : 0); ++branch) {
    Number t = (-projection + (branch == 0 ? -delta : delta)) / length;
    if (!accepts(a, t)) continue;
    Vec point = a.origin + a.direction * t;
    if (accepts(b, point)) result.push_back({branch, point});
  }
  if (result.empty()) throw Invalid("outside_domain");
  return result;
}

std::vector<Candidate> intersections(const Circle& a, const Circle& b) {
  Vec axis = b.center - a.center;
  Number length = norm2(axis);
  if (sign(length) == 0) {
    if (sign(a.radius2 - b.radius2) == 0) {
      if (a.halfAxis && b.halfAxis && sign(cross(*a.halfAxis, *b.halfAxis)) == 0 &&
          sign(dot(*a.halfAxis, *b.halfAxis)) < 0) {
        return {{0, a.center - *a.halfAxis}, {1, a.center + *a.halfAxis}};
      }
      throw Invalid("coincident");
    }
    throw Invalid("no_intersection");
  }
  Number twiceBase = a.radius2 - b.radius2 + length;
  Number determinant = Number(4) * length * a.radius2 - square(twiceBase);
  int mode = sign(determinant);
  if (mode < 0) throw Invalid("no_intersection");
  Number divisor = Number(2) * length;
  Vec midpoint = a.center + axis * (twiceBase / divisor);
  std::vector<Candidate> result;
  Vec offset = Vec{-axis.y, axis.x} * (root(determinant) / divisor);
  for (int branch = 0; branch <= (mode > 0 ? 1 : 0); ++branch) {
    Vec point = branch == 0 ? midpoint + offset : midpoint - offset;
    if (accepts(a, point) && accepts(b, point)) result.push_back({branch, point});
  }
  if (result.empty()) throw Invalid("outside_domain");
  return result;
}

std::vector<Candidate> intersections(const Object& a, const Object& b) {
  if (auto line = std::get_if<Linear>(&a)) {
    if (auto other = std::get_if<Linear>(&b)) return intersections(*line, *other);
    if (auto ring = std::get_if<Circle>(&b)) return intersections(*line, *ring);
  }
  if (auto ring = std::get_if<Circle>(&a)) {
    if (auto line = std::get_if<Linear>(&b)) return intersections(*line, *ring);
    if (auto other = std::get_if<Circle>(&b)) return intersections(*ring, *other);
  }
  throw Invalid("wrong_type");
}

std::string token() {
  std::string value;
  if (!(std::cin >> value)) throw Invalid("invalid_protocol");
  return value;
}

class Scene {
 public:
  std::map<std::string, Object> objects;
  std::map<std::string, std::string> pointSources;
  std::vector<std::string> output;
  const Object& get(const std::string& id) const {
    auto item = objects.find(id);
    if (item == objects.end()) throw Invalid("unknown_object");
    return item->second;
  }
  template<class T> const T& as(const std::string& id) const {
    if (auto item = std::get_if<T>(&get(id))) return *item;
    throw Invalid("wrong_type");
  }
  void add(const std::string& id, Object object, bool show = true) {
    if (!objects.emplace(id, std::move(object)).second) throw Invalid("duplicate_id");
    if (show) output.push_back(id);
  }
  void initial() {
    auto id = token(), type = token();
    if (type == "P") {
      Number x = rational(token()), y = rational(token());
      add(id, Vec{x, y}, !id.starts_with("gp:"));
    } else if (type == "C") {
      Number x = rational(token()), y = rational(token()), radius2 = rational(token());
      add(id, circle({x, y}, radius2));
    } else if (type == "H") {
      const Vec& a = as<Vec>(token());
      const Vec& b = as<Vec>(token());
      Vec half = (b - a) * (Number(1) / Number(2));
      Circle arc = circle(a + half, norm2(half));
      arc.halfAxis = half;
      add(id, arc);
    } else {
      if (type != "L" && type != "R" && type != "S") throw Invalid("wrong_type");
      auto a = token(), b = token();
      add(id, linear(type[0], as<Vec>(a), as<Vec>(b)), !id.starts_with("gx:") && !id.starts_with("gy:"));
    }
  }
  void operation() {
    auto id = token(), op = token(), a = token(), b = token();
    if (op == "line") {
      add(id, linear('L', as<Vec>(a), as<Vec>(b)));
    } else if (op == "circle") {
      auto c = token();
      add(id, circle(as<Vec>(a), norm2(as<Vec>(b) - as<Vec>(c))));
    } else if (op == "intersect") {
      const int branch = std::stoi(token());
      for (const auto& candidate : intersections(get(a), get(b))) {
        if (candidate.branch == branch) { add(id, candidate.point); return; }
      }
      throw Invalid("invalid_branch");
    } else if (op == "pointOnLine") {
      const auto& source = as<Linear>(a);
      Number t = decimal(b);
      if (!accepts(source, t)) throw Invalid("outside_domain");
      add(id, source.origin + source.direction * t);
      pointSources.emplace(id, a);
    } else if (op == "pointOnCircle") {
      const auto& source = as<Circle>(a);
      Number t = decimal(b), side = decimal(token());
      if (sign(abs(t) - Number(1)) > 0 || sign(square(side) - Number(1)) != 0) {
        throw Invalid("outside_domain");
      }
      // Rational half-angle parametrization, reflected about the y-axis for the left half.
      Number t2 = square(t);
      Vec direction{side * (Number(1) - t2), Number(2) * t};
      if (source.halfAxis) {
        if (sign(t) < 0) throw Invalid("outside_domain");
        const Vec& axis = *source.halfAxis;
        const Vec normal{-axis.y, axis.x};
        add(id, source.center + (axis * direction.x + normal * direction.y) * (Number(1) / (Number(1) + t2)));
      } else {
        Number scale = root(source.radius2) / (Number(1) + t2);
        add(id, source.center + direction * scale);
      }
      pointSources.emplace(id, a);
    } else if (op == "pointInCell") {
      Number u = decimal(token()), v = decimal(token());
      if (sign(u) < 0 || sign(v) < 0 || sign(u - Number(1)) > 0 || sign(v - Number(1)) > 0) {
        throw Invalid("outside_domain");
      }
      add(id, Vec{decimal(a) + u, decimal(b) + v});
    } else {
      throw Invalid("invalid_operation");
    }
  }
};

enum class Truth { No, Yes, Unknown };

Truth all(Truth a, Truth b) {
  if (a == Truth::No || b == Truth::No) return Truth::No;
  if (a == Truth::Unknown || b == Truth::Unknown) return Truth::Unknown;
  return Truth::Yes;
}

Truth any(Truth a, Truth b) {
  if (a == Truth::Yes || b == Truth::Yes) return Truth::Yes;
  if (a == Truth::Unknown || b == Truth::Unknown) return Truth::Unknown;
  return Truth::No;
}

Truth compare(const Number& a, bool inclusive = true) {
  try {
    int s = sign(a);
    return (s < 0 || (inclusive && s == 0)) ? Truth::Yes : Truth::No;
  } catch (const Uncertain&) {
    if (inclusive && mpfr_sgn(a.hi.value) <= 0) return Truth::Yes;
    if (!inclusive && mpfr_sgn(a.lo.value) >= 0) return Truth::No;
    return Truth::Unknown;
  }
}

Truth lengthsMatch(const Number& squaredA, const Number& squaredB, const Number& tolerance) {
  // |sqrt(a) - sqrt(b)| <= eps iff x <= 0 or x² <= 4ab, with x = a + b - eps².
  Number difference = squaredA + squaredB - square(tolerance);
  const auto nonpositive = compare(difference);
  if (nonpositive == Truth::Yes) return Truth::Yes;
  return any(nonpositive, compare(square(difference) - Number(4) * squaredA * squaredB));
}

Truth nearLine(const Vec& delta, const Vec& d, const Number& epsilon) {
  return compare(square(cross(delta, d)) - square(epsilon) * norm2(d));
}

struct Constraint { std::string op; std::vector<std::string> args; Number factor = 1; };

Truth constraint(const Scene& scene, const Constraint& c, const Number& eps) {
  auto p = [&](int i) -> const Vec& { return scene.as<Vec>(c.args.at(i)); };
  if (c.args[0] == c.args[1]) {
    if (c.op == "samePoint" || c.op == "sameLine" || c.op == "sameCircle") return Truth::Yes;
    if (c.op == "distinct") return Truth::No;
  }
  if (c.op == "samePoint") return compare(norm2(p(0) - p(1)) - square(eps));
  if (c.op == "distinct") return compare(square(eps) - norm2(p(0) - p(1)), false);
  if (c.op == "perpendicular") {
    Vec a = p(1) - p(0), b = p(3) - p(2);
    Number a2 = norm2(a), b2 = norm2(b);
    if (sign(a2) == 0 || sign(b2) == 0) return Truth::No;
    return compare(square(dot(a, b)) - square(eps) * a2 * b2);
  }
  if (c.op == "insideGrid") {
    const Vec& point = p(0);
    const Vec& low = p(1);
    const Vec& high = p(2);
    return all(all(compare(low.x - point.x - eps), compare(point.x - high.x - eps)),
        all(compare(low.y - point.y - eps), compare(point.y - high.y - eps)));
  }
  if (c.op == "equalAngle") {
    const Vec a = p(0) - p(1), b = p(2) - p(1), d = p(3) - p(4), e = p(5) - p(4);
    const Number lengthA = norm2(a) * norm2(b), lengthB = norm2(d) * norm2(e);
    if (sign(lengthA) == 0 || sign(lengthB) == 0) return Truth::No;
    return compare(abs(dot(a, b) / root(lengthA) - dot(d, e) / root(lengthB)) - eps);
  }
  if (c.op == "equalLength" || c.op == "lengthRatio") {
    return lengthsMatch(norm2(p(0) - p(1)), square(c.factor) * norm2(p(2) - p(3)), eps);
  }
  if (c.op == "sameLine") {
    const auto& a = scene.as<Linear>(c.args[0]);
    const auto& b = scene.as<Linear>(c.args[1]);
    auto angular = compare(square(cross(a.direction, b.direction))
        - square(eps) * norm2(a.direction) * norm2(b.direction));
    return all(angular, all(nearLine(b.origin - a.origin, a.direction, eps),
        nearLine(a.origin - b.origin, b.direction, eps)));
  }
  if (c.op == "sameCircle") {
    const auto& a = scene.as<Circle>(c.args[0]);
    const auto& b = scene.as<Circle>(c.args[1]);
    if (a.halfAxis.has_value() != b.halfAxis.has_value()) return Truth::No;
    auto result = all(compare(norm2(a.center - b.center) - square(eps)), lengthsMatch(a.radius2, b.radius2, eps));
    if (a.halfAxis) result = all(result, all(nearLine(*a.halfAxis, *b.halfAxis, eps),
        compare(-dot(*a.halfAxis, *b.halfAxis), false)));
    return result;
  }
  if (c.op == "onObject") {
    auto source = scene.pointSources.find(c.args[0]);
    if (source != scene.pointSources.end() && source->second == c.args[1]) return Truth::Yes;
    const auto& object = scene.get(c.args[1]);
    if (auto a = std::get_if<Linear>(&object)) {
      Vec delta = p(0) - a->origin;
      auto result = nearLine(delta, a->direction, eps);
      if (a->kind == 'L') return result;
      Number margin = eps * norm(a->direction);
      Number projection = dot(delta, a->direction);
      result = all(result, compare(-projection - margin));
      if (a->kind == 'S') result = all(result, compare(projection - norm2(a->direction) - margin));
      return result;
    }
    if (auto a = std::get_if<Circle>(&object)) {
      Vec delta = p(0) - a->center;
      Truth result = lengthsMatch(norm2(delta), a->radius2, eps);
      if (a->halfAxis) result = all(result, compare(-cross(*a->halfAxis, delta) - eps * norm(*a->halfAxis)));
      return result;
    }
    throw Invalid("wrong_type");
  }
  Vec direction = p(2) - p(1), delta = p(0) - p(1);
  Number length2 = norm2(direction);
  if (sign(length2) == 0) return Truth::No;
  Truth result = nearLine(delta, direction, eps);
  if (c.op == "collinear") return result;
  if (c.op == "onRay") return all(result, compare(-dot(delta, direction) - eps * root(length2)));
  if (c.op == "onExtension") return all(result, compare(length2 - dot(delta, direction), false));
  throw Invalid("invalid_constraint");
}

std::string coords(const Vec& p) { return "\"x\":" + display(p.x) + ",\"y\":" + display(p.y); }

std::string render(const Object& object) {
  if (auto p = std::get_if<Vec>(&object)) return "\"type\":\"Point\"," + coords(*p);
  if (auto a = std::get_if<Linear>(&object)) {
    std::string kind = a->kind == 'L' ? "Line" : a->kind == 'S' ? "Segment" : "Ray";
    return "\"type\":\"" + kind + "\",\"origin\":{" + coords(a->origin) + "},\"direction\":{" + coords(a->direction) + "}";
  }
  const auto& c = std::get<Circle>(object);
  std::string rendering = "\"type\":\"Circle\",\"center\":{" + coords(c.center) + "},\"radius\":" + display(root(c.radius2));
  if (c.halfAxis) rendering += ",\"diameter\":[{" + coords(c.center - *c.halfAxis) + "},{" + coords(c.center + *c.halfAxis) + "}]";
  return rendering;
}

int main() {
  int step = 0, digits = 0;
  try {
    digits = std::stoi(token());
    precision = (digits * 3322L + 999) / 1000 + 32;
    const auto mode = token();
    Scene scene;
    const int initial = std::stoi(token());
    for (int i = 0; i < initial; ++i) scene.initial();
    const int count = std::stoi(token());
    for (step = 1; step <= count; ++step) scene.operation();
    step = 0;
    std::string result = "{\"precision\":" + std::to_string(digits);
    if (mode == "solve") {
      Number eps = decimal(token());
      int groupCount = std::stoi(token());
      Truth verdict = Truth::No;
      for (int group = 0; group < groupCount; ++group) {
        Truth groupResult = Truth::Yes;
        int count = std::stoi(token());
        for (int i = 0; i < count; ++i) {
          Constraint c;
          c.op = token();
          const int n = std::stoi(token());
          for (int j = 0; j < n; ++j) c.args.push_back(token());
          if (c.op == "lengthRatio") c.factor = decimal(token());
          if (groupResult == Truth::No || verdict == Truth::Yes) continue;
          Truth value;
          try { value = constraint(scene, c, eps); }
          catch (const Uncertain&) { value = Truth::Unknown; }
          groupResult = all(groupResult, value);
        }
        verdict = any(verdict, groupResult);
      }
      std::string status = verdict == Truth::Yes ? "AC" : verdict == Truth::No ? "WA" : "UNCERTAIN";
      result += ",\"status\":\"" + status + "\"}";
    } else if (mode == "probe") {
      auto a = token(), b = token();
      auto candidates = intersections(scene.get(a), scene.get(b));
      result += ",\"status\":\"OK\",\"candidates\":[";
      for (std::size_t i = 0; i < candidates.size(); ++i) {
        if (i) result += ',';
        result += "{\"branch\":" + std::to_string(candidates[i].branch) + ',' + coords(candidates[i].point) + '}';
      }
      result += "]}";
    } else if (mode == "preview") {
      result += ",\"status\":\"OK\",\"objects\":[";
      for (std::size_t i = 0; i < scene.output.size(); ++i) {
        if (i) result += ',';
        const auto& id = scene.output[i];
        result += "{\"id\":\"" + id + "\"," + render(scene.get(id)) + '}';
      }
      result += "]}";
    } else {
      throw Invalid("invalid_protocol");
    }
    std::cout << result << '\n';
  } catch (const Uncertain& e) {
    std::cout << "{\"status\":\"UNCERTAIN\",\"precision\":" << digits
              << ",\"step\":" << step << ",\"code\":\"" << e.what() << "\"}\n";
  } catch (const Invalid& e) {
    std::cout << "{\"status\":\"INVALID\",\"precision\":" << digits
              << ",\"step\":" << step << ",\"code\":\"" << e.what() << "\"}\n";
  } catch (const std::exception&) {
    return 2;
  }
}
