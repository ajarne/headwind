package dev.headwind.receipts;

import com.intellij.model.Pointer;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.platform.backend.documentation.DocumentationResult;
import com.intellij.platform.backend.documentation.DocumentationTarget;
import com.intellij.platform.backend.documentation.DocumentationTargetProvider;
import com.intellij.platform.backend.presentation.TargetPresentation;
import com.intellij.psi.PsiFile;
import java.util.List;

/** What a number is, for whoever rests the mouse on it. */
public final class ReceiptHover implements DocumentationTargetProvider {
    @Override
    public List<? extends DocumentationTarget> documentationTargets(PsiFile file, int offset) {
        Ledger ledger = Ledger.of(file);
        if (ledger == null || ledger.record() == null) return List.of();
        for (Receipts.Receipt receipt : Receipts.in(file.getText()))
            if (offset >= receipt.start() && offset <= receipt.commentEnd()) return List.of(target(ledger, receipt));
        return List.of();
    }

    private static DocumentationTarget target(Ledger ledger, Receipts.Receipt receipt) {
        Json.Value value = Receipts.lookUp(ledger.record(), receipt.path());
        String raw =
                value == null
                        ? "nothing"
                        : value.content() instanceof Json.Digits digits ? digits.text() : String.valueOf(value.content());
        String expected = ledger.expected(receipt);
        String verdict =
                expected == null
                        ? "The record has no number there."
                        : Receipts.same(receipt.shown(), expected)
                                ? "The document says the same."
                                : "The document says " + receipt.shown() + ".";
        return new Shown(
                receipt.path(),
                "<b>"
                        + StringUtil.escapeXmlEntities(receipt.path())
                        + "</b><br>in "
                        + StringUtil.escapeXmlEntities(ledger.file().getName())
                        + " is <code>"
                        + StringUtil.escapeXmlEntities(raw)
                        + "</code>"
                        + (expected == null ? "" : ", written as <b>" + StringUtil.escapeXmlEntities(expected) + "</b>")
                        + ".<p>"
                        + StringUtil.escapeXmlEntities(verdict)
                        + "</p>");
    }

    private record Shown(String title, String html) implements DocumentationTarget {
        @Override
        public Pointer<? extends DocumentationTarget> createPointer() {
            return Pointer.hardPointer(this);
        }

        @Override
        public TargetPresentation computePresentation() {
            return TargetPresentation.builder(title).presentation();
        }

        @Override
        public DocumentationResult computeDocumentation() {
            return DocumentationResult.documentation(html);
        }
    }
}
