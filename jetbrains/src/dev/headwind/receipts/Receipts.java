package dev.headwind.receipts;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Numbers with a receipt. In a document a number is followed by a comment that says where it comes from and how it is
 * written: {@code 12<!--=habits.any.product.miss.forecast:.0pt-->}. Readers see only the number.
 *
 * <p>No class of the IDE is used here, so all of it is tested without one.
 */
final class Receipts {
    /** One number and its comment. All places are offsets in the document. */
    record Receipt(int start, int end, String shown, String path, String format, int commentStart, int commentEnd) {
        String comment() {
            return "<!--=" + path + (format == null ? "" : ":" + format) + "-->";
        }
    }

    /** A number in the prose that has no receipt. */
    record Loose(int start, int end, String shown, boolean points) {}

    /** A field of the record that would be written like a number in the text. */
    record Match(String path, String format) {}

    private static final Pattern QUOTE = Pattern.compile("([^\\s|(*]+)<!--=([^:>]+?)(?::([^>]+?))?-->");
    private static final Pattern FORMAT = Pattern.compile("(\\+?)(,?)(?:\\.(\\d+))?(f|%|pt)?");
    private static final Pattern NUMBER =
            Pattern.compile("(?<![\\w.,/#=\\-])(\\d[\\d,]*(?:\\.\\d+)?)(%|(?= (?:percentage )?points?\\b))");
    /** Code, links and comments are not prose. */
    private static final Pattern NOT_PROSE =
            Pattern.compile("(?ms)^```.*?^```|`[^`\\n]*`|\\]\\([^)\\s]*\\)|<!--.*?-->|<[a-z/][^>]*>");
    /** Stands for what is not prose. No letter and no digit, so that a word before it still ends there. */
    private static final char HIDDEN = '\u0001';
    /** Written behind a number that is meant to be a plain word, such as 100% or the 50% of a coin. */
    static final String BY_HAND = "<!--by hand-->";

    private Receipts() {}

    static List<Receipt> in(CharSequence text) {
        List<Receipt> found = new ArrayList<>();
        Matcher quote = QUOTE.matcher(text);
        while (quote.find())
            found.add(
                    new Receipt(
                            quote.start(1),
                            quote.end(1),
                            quote.group(1),
                            quote.group(2),
                            quote.group(3),
                            quote.end(1),
                            quote.end()));
        return found;
    }

    /** Percentages and points without a receipt, in the running text only. */
    static List<Loose> loose(CharSequence text) {
        StringBuilder prose = new StringBuilder(text);
        Matcher other = NOT_PROSE.matcher(text);
        while (other.find()) {
            // a receipt and the note "by hand" stay visible, they belong to the number before them
            if (text.subSequence(other.start(), other.end()).toString().startsWith("<!--=")) continue;
            if (text.subSequence(other.start(), other.end()).toString().equals(BY_HAND)) continue;
            for (int i = other.start(); i < other.end(); i++) if (prose.charAt(i) != '\n') prose.setCharAt(i, HIDDEN);
        }
        List<Loose> found = new ArrayList<>();
        Matcher number = NUMBER.matcher(prose);
        while (number.find()) {
            boolean points = number.group(2).isEmpty();
            String rest = prose.substring(number.end(), Math.min(prose.length(), number.end() + BY_HAND.length()));
            if (rest.startsWith("<!--=") || rest.equals(BY_HAND)) continue;
            found.add(new Loose(number.start(), number.end(), number.group(), points));
        }
        return found;
    }

    /**
     * The value at {@code a.b.0.c}, or null if there is none. A path whose parts contain dots is written with slashes: {@code
     * kinds/last 20/claimed}.
     */
    static Json.Value lookUp(Json.Value record, String path) {
        Json.Value here = record;
        for (String key : path.split(path.contains("/") ? "/" : "\\.")) {
            if (here == null) return null;
            if (here.content() instanceof Map<?, ?> map) here = (Json.Value) map.get(key);
            else if (here.content() instanceof List<?> list) here = item(list, key);
            else return null;
        }
        return here;
    }

    private static Json.Value item(List<?> list, String key) {
        try {
            int i = Integer.parseInt(key);
            return (Json.Value) list.get(i < 0 ? i + list.size() : i);
        } catch (NumberFormatException | IndexOutOfBoundsException e) {
            return null;
        }
    }

    /**
     * A value as the document has to show it. The formats are Python's, and {@code pt} for points of a percentage: 0.1223 is 12
     * with {@code .0pt} and 12.2 with {@code .1pt}.
     *
     * @return null if the value cannot be written in this format
     */
    static String write(Object value, String format) {
        if (value instanceof String text) return text;
        if (!(value instanceof Json.Digits digits)) return null;
        if (format == null) return digits.text().replace('-', '−');
        Matcher spec = FORMAT.matcher(format);
        if (!spec.matches()) return null;
        boolean sign = !spec.group(1).isEmpty(), thousands = !spec.group(2).isEmpty();
        String kind = spec.group(4);
        if (kind == null && spec.group(3) != null) return null;
        double number = digits.number() * ("%".equals(kind) || "pt".equals(kind) ? 100 : 1);
        // the exact binary value, and ties to the even digit: what Python does
        int places = kind == null ? Math.max(new BigDecimal(digits.text()).scale(), 0) : spec.group(3) == null ? 0 : Integer.parseInt(spec.group(3));
        BigDecimal rounded = new BigDecimal(number).setScale(places, RoundingMode.HALF_EVEN);
        String shown = String.format(Locale.ROOT, thousands ? "%,." + places + "f" : "%." + places + "f", rounded.abs());
        String before = number < 0 ? "−" : sign ? "+" : "";
        return before + shown + ("%".equals(kind) ? "%" : "");
    }

    /** Both kinds of minus are fine. */
    static boolean same(String shown, String expected) {
        return shown.replace('-', '−').equals(expected);
    }

    /** Fields of the record that read like this number, those with the most words of the sentence in their path first. */
    static List<Match> like(Json.Value record, Loose number, String sentence, int most) {
        int places = number.shown().contains(".") ? number.shown().replace("%", "").split("\\.")[1].length() : 0;
        String format = "." + places + (number.points() ? "pt" : "%");
        List<Match> found = new ArrayList<>();
        collect(record, "", false, number.shown(), format, found);
        List<String> words = List.of(sentence.toLowerCase(Locale.ROOT).split("[^a-z0-9]+"));
        Comparator<Match> close =
                Comparator.comparingInt(
                        m -> {
                            int shared = 0;
                            for (String part : m.path().toLowerCase(Locale.ROOT).split("[^a-z0-9]+"))
                                if (part.length() > 2 && words.stream().anyMatch(w -> w.length() > 2 && (w.startsWith(part) || part.startsWith(w)))) shared++;
                            return -shared;
                        });
        found.sort(close.thenComparingInt(m -> m.path().length()));
        return List.copyOf(found.subList(0, Math.min(most, found.size())));
    }

    private static void collect(Json.Value value, String path, boolean slashes, String shown, String format, List<Match> found) {
        if (value.content() instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String name = (String) entry.getKey();
                if (name.contains(">") || name.contains(":") || name.contains("/")) continue; // cannot be written in a comment
                boolean dots = slashes || name.contains(".");
                collect((Json.Value) entry.getValue(), join(path, name, slashes, dots), dots, shown, format, found);
            }
        } else if (value.content() instanceof List<?> list) {
            for (int i = 0; i < list.size(); i++)
                collect((Json.Value) list.get(i), join(path, String.valueOf(i), slashes, slashes), slashes, shown, format, found);
        } else if (value.content() instanceof Json.Digits digits && Math.abs(digits.number()) <= 1) {
            String written = write(digits, format);
            if (written != null && written.equals(shown)) found.add(new Match(path, format));
        }
    }

    private static String join(String path, String name, boolean before, boolean now) {
        if (path.isEmpty()) return name;
        if (now && !before) return path.replace('.', '/') + "/" + name;
        return path + (now ? "/" : ".") + name;
    }
}
