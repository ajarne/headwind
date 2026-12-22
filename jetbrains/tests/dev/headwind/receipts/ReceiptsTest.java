package dev.headwind.receipts;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/**
 * Checks everything that needs no IDE: {@code java dev.headwind.receipts.ReceiptsTest [record.json default document...]}. With
 * documents it also proves that the plugin and the Python that writes these numbers agree on every one of them.
 */
public final class ReceiptsTest {
    private static int checks;

    public static void main(String[] files) throws Exception {
        formats();
        paths();
        receipts();
        loose();
        broken();
        if (files.length > 2) documents(files);
        System.out.println(checks + " checks passed");
    }

    private static void formats() {
        same("12", write("0.1223", ".0pt"));
        same("12.2", write("0.1223", ".1pt"));
        same("+3.6", write("0.0361", "+.1pt"));
        same("−1.7", write("-0.0171", ".1pt"));
        same("44%", write("0.4412", ".0%"));
        same("97.4%", write("0.9741", ".1%"));
        same("3,655", write("3655.0", ",.0f"));
        same("3,227,097", write("3227097", ","));
        same("0.361", write("0.36149", ".3f"));
        same("22", write("0.2244", "pt"));
        same("63%", write("0.63", "%"));
        same("0", write("0.4", ".0f"));
        // ties go to the even digit, as in Python: format(0.125, '.0%') is 12%, format(0.375, '.0%') is 38%
        same("12%", write("0.125", ".0%"));
        same("38%", write("0.375", ".0%"));
        same("2", write("2.5", ".0f"));
        // without a format the digits of the file
        same("32", write("32", null));
        same("0.3", write("0.3", null));
        same(null, write("1", "x"));
        same("LCS", Receipts.write("LCS", ".0%"));
        same(null, Receipts.write(true, ".0%"));
    }

    private static void paths() {
        Json.Value record =
                Json.read("{\"a\": {\"b\": [0.1, {\"c\": 0.25}]}, \"kinds\": {\"last 20\": {\"x\": 3}, \"s, p < 0.05\": {\"x\": 4}}, \"q\\u0041\": null}");
        same("25%", found(record, "a.b.1.c", ".0%"));
        same("25%", found(record, "a.b.-1.c", ".0%"));
        same("3", found(record, "kinds/last 20/x", ","));
        same("4", found(record, "kinds/s, p < 0.05/x", ","));
        for (String path : List.of("a.b.2", "a.b.x", "a.c", "a.b.0.c", "nothing")) same(null, Receipts.lookUp(record, path));
        // an editor can jump to the value
        String text = "{\"a\": [1, 22.5]}";
        same("22.5", text.substring(Receipts.lookUp(Json.read(text), "a.1").offset()).substring(0, 4));
        Receipts.Loose quarter = new Receipts.Loose(0, 3, "25%", false);
        same("[Match[path=a.b.1.c, format=.0%]]", Receipts.like(record, quarter, "about c", 3));
    }

    private static void receipts() {
        String text = "| **1.75<!--=bans.ours:.2f-->** | (5%<!--=x.y--> to 7%<!--=x.z:.0%-->) and 9 <!--=no.number-->";
        List<Receipts.Receipt> found = Receipts.in(text);
        same("3", found.size());
        same("1.75", found.get(0).shown());
        same("bans.ours", found.get(0).path());
        same(".2f", found.get(0).format());
        same("5%", found.get(1).shown());
        same(null, found.get(1).format());
        for (Receipts.Receipt r : found) {
            same(r.shown(), text.substring(r.start(), r.end()));
            same(r.comment(), text.substring(r.commentStart(), r.commentEnd()));
        }
        same(true, Receipts.same("-1.7", "−1.7"));
    }

    private static void loose() {
        String text =
                """
                Error fell by 12% and 3.5 points. A coin has 50%<!--by hand-->, the tape 18%<!--=a.b--> or 12<!--=a.c:.0pt--> points.
                `40%` in code, [a link](x/20%25), <img width="80%">, version 1.2.3 and 2026-09-02 are something else.
                <!-- a comment with 99% -->
                ```sh
                echo 77%
                ```
                Then 1,234 percentage points, and 7 points<!-- a source -->.
                """;
        same("[12%, 3.5, 1,234, 7]", Receipts.loose(text).stream().map(Receipts.Loose::shown).toList());
        for (Receipts.Loose n : Receipts.loose(text)) same(n.shown(), text.substring(n.start(), n.end()));
    }

    private static void broken() {
        for (String text : List.of("", "{", "{\"a\" 1}", "[1,", "tru", "{\"a\": 1} 2", "\"open", "{a: 1}", "[1 2]")) {
            try {
                Json.read(text);
            } catch (Json.Broken e) {
                checks++;
                continue;
            }
            throw new AssertionError("read " + text);
        }
    }

    /** Every number of a document that Python filled in. */
    private static void documents(String[] files) throws Exception {
        Json.Value record = Json.read(Files.readString(Path.of(files[0])));
        String byDefault = files[1].equals("-") ? null : files[1];
        int numbers = 0;
        for (int i = 2; i < files.length; i++) {
            for (Receipts.Receipt r : Receipts.in(Files.readString(Path.of(files[i])))) {
                String expected = found(record, r.path(), r.format() == null ? byDefault : r.format());
                if (expected == null || !Receipts.same(r.shown(), expected))
                    throw new AssertionError(files[i] + ": " + r + " should be " + expected);
                numbers++;
            }
        }
        System.out.println(numbers + " numbers in " + (files.length - 2) + " documents agree with the record");
    }

    private static String write(String digits, String format) {
        return Receipts.write(new Json.Digits(digits), format);
    }

    private static String found(Json.Value record, String path, String format) {
        Json.Value value = Receipts.lookUp(record, path);
        return value == null ? null : Receipts.write(value.content(), format);
    }

    private static void same(Object expected, Object actual) {
        checks++;
        if (!String.valueOf(expected).equals(String.valueOf(actual)))
            throw new AssertionError("expected " + expected + " but was " + actual);
    }
}
