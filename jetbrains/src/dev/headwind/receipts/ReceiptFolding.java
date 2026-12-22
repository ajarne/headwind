package dev.headwind.receipts;

import com.intellij.lang.ASTNode;
import com.intellij.lang.folding.FoldingBuilderEx;
import com.intellij.lang.folding.FoldingDescriptor;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.util.TextRange;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;
import java.util.ArrayList;
import java.util.List;

/** Folds a receipt to a tick, or to a cross and what the record says, so that a document reads like a document. */
public final class ReceiptFolding extends FoldingBuilderEx implements DumbAware {
    @Override
    public FoldingDescriptor[] buildFoldRegions(PsiElement root, Document document, boolean quick) {
        if (quick || !(root instanceof PsiFile file)) return FoldingDescriptor.EMPTY_ARRAY;
        Ledger ledger = Ledger.of(file);
        if (ledger == null || ledger.record() == null) return FoldingDescriptor.EMPTY_ARRAY;
        List<FoldingDescriptor> found = new ArrayList<>();
        for (Receipts.Receipt receipt : Receipts.in(document.getImmutableCharSequence())) {
            String expected = ledger.expected(receipt);
            String sign = expected == null ? "✗ ?" : Receipts.same(receipt.shown(), expected) ? "✓" : "✗ " + expected;
            TextRange range = new TextRange(receipt.commentStart(), receipt.commentEnd());
            found.add(new FoldingDescriptor(file.getNode(), range, null, sign));
        }
        return found.toArray(FoldingDescriptor.EMPTY_ARRAY);
    }

    @Override
    public String getPlaceholderText(ASTNode node) {
        return "✓";
    }

    @Override
    public boolean isCollapsedByDefault(ASTNode node) {
        return true;
    }
}
