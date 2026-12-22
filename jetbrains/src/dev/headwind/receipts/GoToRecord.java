package dev.headwind.receipts;

import com.intellij.codeInsight.navigation.actions.GotoDeclarationHandler;
import com.intellij.openapi.editor.Editor;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;

/** Ctrl or Cmd and a click on a number opens the record where it says so. */
public final class GoToRecord implements GotoDeclarationHandler {
    @Override
    public PsiElement[] getGotoDeclarationTargets(PsiElement source, int offset, Editor editor) {
        if (source == null) return null;
        PsiFile file = source.getContainingFile();
        Ledger ledger = file == null ? null : Ledger.of(file);
        if (ledger == null || ledger.record() == null) return null;
        for (Receipts.Receipt receipt : Receipts.in(file.getText())) {
            if (offset < receipt.start() || offset > receipt.commentEnd()) continue;
            Json.Value value = Receipts.lookUp(ledger.record(), receipt.path());
            PsiFile record = value == null ? null : file.getManager().findFile(ledger.file());
            PsiElement target = record == null ? null : record.findElementAt(value.offset());
            return target == null ? null : new PsiElement[] {target};
        }
        return null;
    }
}
