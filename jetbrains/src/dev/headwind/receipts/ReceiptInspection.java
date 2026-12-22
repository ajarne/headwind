package dev.headwind.receipts;

import com.intellij.codeInspection.InspectionManager;
import com.intellij.codeInspection.LocalInspectionTool;
import com.intellij.codeInspection.LocalQuickFix;
import com.intellij.codeInspection.ProblemDescriptor;
import com.intellij.codeInspection.ProblemHighlightType;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.TextRange;
import com.intellij.psi.PsiFile;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/** Both inspections work on the text of a document, so they run in every JetBrains IDE, with or without its Markdown plugin. */
abstract class ReceiptInspection extends LocalInspectionTool {
    @Override
    public boolean runForWholeFile() {
        return true;
    }

    @Override
    public final ProblemDescriptor[] checkFile(PsiFile file, InspectionManager manager, boolean isOnTheFly) {
        // a Markdown file may have a second tree for the HTML in it, once is enough
        if (file.getViewProvider().getPsi(file.getViewProvider().getBaseLanguage()) != file) return null;
        Ledger ledger = Ledger.of(file);
        if (ledger == null) return null;
        List<ProblemDescriptor> found = new ArrayList<>();
        check(
                file,
                ledger,
                (start, end, message, fixes) ->
                        found.add(
                                manager.createProblemDescriptor(
                                        file,
                                        new TextRange(start, end),
                                        message,
                                        ProblemHighlightType.GENERIC_ERROR_OR_WARNING,
                                        isOnTheFly,
                                        fixes)));
        return found.toArray(ProblemDescriptor.EMPTY_ARRAY);
    }

    abstract void check(PsiFile file, Ledger ledger, Report report);

    interface Report {
        void problem(int start, int end, String message, LocalQuickFix... fixes);
    }

    /** A number that is not what the record says, or whose receipt leads nowhere. */
    public static final class Stale extends ReceiptInspection {
        @Override
        void check(PsiFile file, Ledger ledger, Report report) {
            for (Receipts.Receipt receipt : Receipts.in(file.getText())) {
                if (ledger.broken() != null) {
                    report.problem(receipt.start(), receipt.commentEnd(), ledger.broken());
                    continue;
                }
                String expected = ledger.expected(receipt);
                if (expected == null)
                    report.problem(
                            receipt.commentStart(),
                            receipt.commentEnd(),
                            "The record has no number at " + receipt.path());
                else if (!Receipts.same(receipt.shown(), expected))
                    report.problem(
                            receipt.start(),
                            receipt.end(),
                            "The record says " + expected + ", not " + receipt.shown(),
                            new Correct(receipt, expected));
            }
        }
    }

    /** A percentage or a number of points that nobody can trace. */
    public static final class Loose extends ReceiptInspection {
        private static final int OFFERS = 3;

        @Override
        void check(PsiFile file, Ledger ledger, Report report) {
            if (ledger.broken() != null) return;
            String text = file.getText();
            for (Receipts.Loose number : Receipts.loose(text)) {
                List<LocalQuickFix> fixes = new ArrayList<>();
                String sentence = text.substring(Math.max(0, number.start() - 160), Math.min(text.length(), number.end() + 160));
                for (Receipts.Match match : Receipts.like(ledger.record(), number, sentence, OFFERS)) {
                    String comment = "<!--=" + match.path() + ":" + match.format() + "-->";
                    fixes.add(new Explain(number, "It is " + match.path(), comment));
                }
                fixes.add(new Explain(number, "It was written by hand", Receipts.BY_HAND));
                report.problem(
                        number.start(),
                        number.end(),
                        "Where does " + number.shown() + (number.points() ? " points" : "") + " come from?",
                        fixes.toArray(LocalQuickFix.EMPTY_ARRAY));
            }
        }
    }

    /** One change of the text. The number is looked up again, because "fix all" moves everything behind a changed number. */
    private abstract static class Change implements LocalQuickFix {
        /** Where to write, or null if the number is no longer there. */
        abstract TextRange place(CharSequence text);

        abstract String written();

        @Override
        public final void applyFix(Project project, ProblemDescriptor descriptor) {
            Document document = descriptor.getPsiElement().getContainingFile().getViewProvider().getDocument();
            TextRange place = document == null ? null : place(document.getCharsSequence());
            if (place != null) document.replaceString(place.getStartOffset(), place.getEndOffset(), written());
        }
    }

    private static final class Correct extends Change {
        private final Receipts.Receipt receipt;
        private final String expected;

        Correct(Receipts.Receipt receipt, String expected) {
            this.receipt = receipt;
            this.expected = expected;
        }

        @Override
        public String getName() {
            return "Write " + expected;
        }

        @Override
        public String getFamilyName() {
            return "Write what the record says";
        }

        @Override
        TextRange place(CharSequence text) {
            return Receipts.in(text).stream()
                    .filter(r -> r.comment().equals(receipt.comment()) && r.shown().equals(receipt.shown()))
                    .min(Comparator.comparingInt(r -> Math.abs(r.start() - receipt.start())))
                    .map(r -> new TextRange(r.start(), r.end()))
                    .orElse(null);
        }

        @Override
        String written() {
            return expected;
        }
    }

    private static final class Explain extends Change {
        private final Receipts.Loose number;
        private final String name;
        private final String comment;

        Explain(Receipts.Loose number, String name, String comment) {
            this.number = number;
            this.name = name;
            this.comment = comment;
        }

        @Override
        public String getName() {
            return name;
        }

        @Override
        public String getFamilyName() {
            return "Say where the number comes from";
        }

        @Override
        TextRange place(CharSequence text) {
            return Receipts.loose(text).stream()
                    .filter(l -> l.shown().equals(number.shown()))
                    .min(Comparator.comparingInt(l -> Math.abs(l.start() - number.start())))
                    .map(l -> TextRange.from(l.end(), 0))
                    .orElse(null);
        }

        @Override
        String written() {
            return comment;
        }
    }
}
