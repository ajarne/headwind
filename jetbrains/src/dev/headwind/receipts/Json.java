package dev.headwind.receipts;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A small JSON reader that remembers where every value stands in the file, so that the editor can jump to it. Numbers keep
 * the digits of the file.
 */
final class Json {
    /** One value: a {@link Map}, a {@link List}, a {@link Digits}, a String, a Boolean or null, and its place in the text. */
    record Value(Object content, int offset) {}

    /** A number as it is written in the file. Python writes 32 and 32.0 differently, and so do the documents. */
    record Digits(String text) {
        double number() {
            return Double.parseDouble(text);
        }
    }

    static final class Broken extends RuntimeException {
        Broken(String what, int offset) {
            super(what + " at character " + offset);
        }
    }

    private final String text;
    private int at;

    private Json(String text) {
        this.text = text;
    }

    static Value read(String text) {
        Json json = new Json(text);
        Value value = json.value();
        json.space();
        if (json.at < text.length()) throw new Broken("Something follows the end", json.at);
        return value;
    }

    private Value value() {
        space();
        int start = at;
        char c = peek();
        Object content =
                switch (c) {
                    case '{' -> object();
                    case '[' -> array();
                    case '"' -> string();
                    case 't' -> word("true", true);
                    case 'f' -> word("false", false);
                    case 'n' -> word("null", null);
                    default -> digits();
                };
        return new Value(content, start);
    }

    private Map<String, Value> object() {
        Map<String, Value> found = new LinkedHashMap<>();
        at++;
        space();
        if (peek() == '}') {
            at++;
            return found;
        }
        while (true) {
            space();
            if (peek() != '"') throw new Broken("A name is missing", at);
            String name = string();
            space();
            expect(':');
            found.put(name, value());
            space();
            if (peek() == ',') at++;
            else break;
        }
        expect('}');
        return found;
    }

    private List<Value> array() {
        List<Value> found = new ArrayList<>();
        at++;
        space();
        if (peek() == ']') {
            at++;
            return found;
        }
        while (true) {
            found.add(value());
            space();
            if (peek() == ',') at++;
            else break;
        }
        expect(']');
        return found;
    }

    private String string() {
        StringBuilder found = new StringBuilder();
        at++;
        while (true) {
            char c = peek();
            at++;
            if (c == '"') return found.toString();
            if (c != '\\') {
                found.append(c);
                continue;
            }
            char escaped = peek();
            at++;
            switch (escaped) {
                case 'n' -> found.append('\n');
                case 't' -> found.append('\t');
                case 'r' -> found.append('\r');
                case 'b' -> found.append('\b');
                case 'f' -> found.append('\f');
                case 'u' -> {
                    if (at + 4 > text.length()) throw new Broken("The text ends too early", at);
                    found.append((char) Integer.parseInt(text.substring(at, at + 4), 16));
                    at += 4;
                }
                default -> found.append(escaped);
            }
        }
    }

    private Digits digits() {
        int start = at;
        while (at < text.length() && "+-.0123456789eE".indexOf(text.charAt(at)) >= 0) at++;
        String found = text.substring(start, at);
        try {
            Double.parseDouble(found);
        } catch (NumberFormatException e) {
            throw new Broken("Not a value", start);
        }
        return new Digits(found);
    }

    private Object word(String word, Object meaning) {
        if (!text.startsWith(word, at)) throw new Broken("Not a value", at);
        at += word.length();
        return meaning;
    }

    private void expect(char c) {
        if (peek() != c) throw new Broken("'" + c + "' is missing", at);
        at++;
    }

    private char peek() {
        if (at >= text.length()) throw new Broken("The text ends too early", at);
        return text.charAt(at);
    }

    private void space() {
        while (at < text.length() && Character.isWhitespace(text.charAt(at))) at++;
    }
}
