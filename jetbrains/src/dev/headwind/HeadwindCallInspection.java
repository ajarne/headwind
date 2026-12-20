package dev.headwind;

import com.google.gson.Strictness;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.intellij.codeInspection.LocalInspectionTool;
import com.intellij.codeInspection.ProblemsHolder;
import com.intellij.json.psi.JsonArray;
import com.intellij.json.psi.JsonBooleanLiteral;
import com.intellij.json.psi.JsonElementGenerator;
import com.intellij.json.psi.JsonFile;
import com.intellij.json.psi.JsonNumberLiteral;
import com.intellij.json.psi.JsonObject;
import com.intellij.json.psi.JsonProperty;
import com.intellij.json.psi.JsonStringLiteral;
import com.intellij.json.psi.JsonValue;
import com.intellij.modcommand.ModPsiUpdater;
import com.intellij.modcommand.PsiUpdateModCommandQuickFix;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.project.DumbAware;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiElementVisitor;
import com.intellij.psi.PsiFile;
import com.intellij.psi.util.PsiTreeUtil;
import java.io.IOException;
import java.io.StringReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** A single JSON file is the entire input. No indexes, network, process launch or match files. */
public final class HeadwindCallInspection extends LocalInspectionTool implements DumbAware {
    private static final Set<String> CARD = Set.of(
            "version", "practice", "team", "map", "setup", "hits", "rounds",
            "forecastPct", "chancePct", "routes", "call", "note");
    private static final Set<String> ROUTE = Set.of("site", "contact", "absent", "present");

    @Override public boolean runForWholeFile() { return true; }

    @Override public PsiElementVisitor buildVisitor(ProblemsHolder holder, boolean isOnTheFly) {
        if (!(holder.getFile() instanceof JsonFile file) || !file.getName().endsWith(".headwind.json")) {
            return PsiElementVisitor.EMPTY_VISITOR;
        }
        return new PsiElementVisitor() {
            @Override public void visitFile(PsiFile visited) {
                if (visited != file) return;
                Card card = parse(file, holder);
                if (card == null) return;
                RouteScore best = card.best();
                if (best.site().equals(card.call().getValue())) return;
                String totals = card.routes().stream()
                        .map(route -> route.site() + " " + route.points(card.chance()))
                        .collect(Collectors.joining(", "));
                holder.registerProblem(card.call(), "At " + card.chance() + "% setup chance, call " + best.site()
                        + ". Route costs in points — " + totals + ". Ties go to the first listed site.",
                        new SetCall(best.site(), best.points(card.chance())));
            }
        };
    }

    record Card(List<RouteScore> routes, int chance, int forecast, JsonStringLiteral call) {
        RouteScore best() { return RouteScore.best(routes, chance); }
    }

    static Card forChance(JsonNumberLiteral element) {
        if (!(element.getParent() instanceof JsonProperty name) || !"chancePct".equals(name.getName())
                || !(element.getContainingFile() instanceof JsonFile file) || !file.getName().endsWith(".headwind.json")
                || file.getTopLevelValue() != name.getParent()) return null;
        return parse(file, null);
    }

    /** The same checks run again when a fix is applied. Never use a recommendation cached before an edit. */
    static Card parse(JsonFile file, ProblemsHolder holder) {
        if (file.getTextLength() > 16384 || file.getText().getBytes(StandardCharsets.UTF_8).length > 16384) {
            if (holder != null) holder.registerProblem(file, "Keep the UTF-8 practice card within 16,384 bytes.");
            return null;
        }
        // The IDE can build a usable syntax tree even for comments and trailing commas.
        // Never suggest a scenario edit on a file the app cannot parse.
        if (PsiTreeUtil.hasErrorElements(file) || !strictJson(file.getText())) {
            if (holder != null && file.getTextLength() != 0) {
                holder.registerProblem(file, "Use valid JSON without comments or trailing commas.");
            }
            return null;
        }
        if (file.getAllTopLevelValues().size() != 1 || !(file.getTopLevelValue() instanceof JsonObject root)) {
            if (holder != null && file.getTextLength() != 0) holder.registerProblem(file, "Use a single Headwind card object.");
            return null;
        }
        Reader r = new Reader(holder);
        r.fields(root, CARD);
        r.integer(root, "version", 1, 1);
        JsonValue practice = value(root, "practice");
        if (!(practice instanceof JsonBooleanLiteral flag && flag.getValue())) {
            r.problem(practice, "Only practice cards are supported. Export from the fictional league.");
        }
        for (String name : List.of("team", "map", "setup")) r.string(root, name, 140, false);
        JsonStringLiteral note = r.string(root, "note", 180, true);
        if (note != null && note.getValue().codePoints().anyMatch(HeadwindCallInspection::unsafeNoteCharacter)) {
            r.problem(note, "Keep the note on one line without control characters or directional overrides.");
        }
        long rounds = r.integer(root, "rounds", 1, 9007199254740991L);
        r.integer(root, "hits", 0, Math.max(0, rounds));
        int forecast = (int) r.integer(root, "forecastPct", 0, 100);
        int chance = (int) r.integer(root, "chancePct", 0, 100);
        JsonStringLiteral call = r.string(root, "call", 1, false);

        JsonValue choices = value(root, "routes");
        List<RouteScore> routes = new ArrayList<>();
        Set<String> sites = new HashSet<>();
        if (choices instanceof JsonArray array && array.getValueList().size() >= 2 && array.getValueList().size() <= 3) {
            for (JsonValue item : array.getValueList()) {
                if (!(item instanceof JsonObject route)) {
                    r.problem(item, "Each route must be an object.");
                    continue;
                }
                r.fields(route, ROUTE);
                JsonStringLiteral site = r.string(route, "site", 1, false);
                if (site == null) continue;
                String name = site.getValue();
                if (!name.matches("[ABC]") || !sites.add(name)) r.problem(site, "Use A, B or C once per site.");
                int contact = (int) r.integer(route, "contact", 0, 10000);
                int absent = (int) r.integer(route, "absent", contact, 1000000);
                int present = (int) r.integer(route, "present", contact, 1000000);
                int extra = present - absent;
                if (extra != 0 && extra != 1000 && extra != 3000) {
                    r.problem(value(route, "present"), "The setup can add only 0, 10 or 30 points to the route cost.");
                }
                routes.add(new RouteScore(name, absent, present));
            }
        } else {
            r.problem(choices, "Compare two or three routes.");
        }
        return r.valid && call != null ? new Card(routes, chance, forecast, call) : null;
    }

    // Keep normal multilingual text, emoji and combining marks intact. Reject
    // line breaks, unmatched surrogates and explicit direction changes in a briefing.
    private static boolean unsafeNoteCharacter(int cp) {
        return Character.isISOControl(cp) || Character.getType(cp) == Character.SURROGATE
                || cp == 0x2028 || cp == 0x2029 || (cp >= 0x202a && cp <= 0x202e)
                || (cp >= 0x2066 && cp <= 0x2069);
    }

    private static boolean strictJson(String source) {
        try (JsonReader reader = new JsonReader(new StringReader(source))) {
            reader.setStrictness(Strictness.STRICT);
            reader.skipValue();
            return reader.peek() == JsonToken.END_DOCUMENT;
        } catch (IOException | IllegalStateException ignored) {
            return false;
        }
    }

    private static JsonValue value(JsonObject owner, String name) {
        JsonProperty prop = owner.findProperty(name);
        return prop == null ? null : prop.getValue();
    }

    private static final class Reader {
        private final ProblemsHolder holder;
        private boolean valid = true;

        Reader(ProblemsHolder holder) { this.holder = holder; }

        void problem(PsiElement element, String explanation) {
            valid = false;
            if (holder != null && element != null) holder.registerProblem(element, explanation);
        }

        void fields(JsonObject owner, Set<String> allowed) {
            Set<String> names = new HashSet<>();
            for (JsonProperty property : owner.getPropertyList()) {
                String name = property.getName();
                if (!allowed.contains(name)) problem(property.getNameElement(), "Unexpected field in a Headwind practice card.");
                if (!names.add(name)) problem(property.getNameElement(), "Duplicate field. Keep one value.");
            }
            List<String> missing = allowed.stream().filter(name -> !names.contains(name)).sorted().toList();
            if (!missing.isEmpty()) problem(owner.getFirstChild(), "Missing fields — " + String.join(", "));
        }

        JsonStringLiteral string(JsonObject owner, String key, int limit, boolean blank) {
            JsonValue node = value(owner, key);
            if (node instanceof JsonStringLiteral text && (blank || !text.getValue().isBlank())
                    && text.getValue().length() <= limit) return text;
            problem(node, "Use " + (blank ? "a" : "a nonempty") + " string for " + key + " (maximum length " + limit + ").");
            return null;
        }

        long integer(JsonObject owner, String key, long min, long max) {
            JsonValue node = value(owner, key);
            if (node instanceof JsonNumberLiteral number && number.getTextLength() <= 64) {
                try {
                    String literal = number.getText();
                    // Bound the written exponent as well as BigDecimal's scale. Zero can
                    // otherwise slip through with exponent 2147483648 and the minimum scale.
                    int e = Math.max(literal.indexOf('e'), literal.indexOf('E'));
                    if (e >= 0) Integer.parseInt(literal, e + 1, literal.length(), 10);
                    long n = new BigDecimal(literal).longValueExact();
                    if (n >= min && n <= max) return n;
                } catch (ArithmeticException | NumberFormatException ignored) {
                    // Explain non-integral and out-of-range values at the literal.
                }
            }
            problem(node, "Use an integer from " + min + " to " + max + " for " + key + ".");
            return min;
        }
    }

    private static final class SetCall extends PsiUpdateModCommandQuickFix {
        private final String label;

        SetCall(String site, String points) { this.label = "Set call to " + site + " (" + points + " points)"; }
        @Override public String getName() { return label; }
        @Override public String getFamilyName() { return "Recalculate Headwind site call"; }

        @Override protected void applyFix(Project project, PsiElement element, ModPsiUpdater updater) {
            if (!(element.getContainingFile() instanceof JsonFile file)) return;
            Card card = parse(file, null);
            if (card != null && card.call() == element) {
                card.call().replace(new JsonElementGenerator(project).createStringLiteral(card.best().site()));
            }
        }
    }
}
