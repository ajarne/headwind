package dev.headwind.test;

import com.intellij.codeInspection.LocalInspectionTool;
import com.intellij.codeInspection.ProblemsHolder;
import com.intellij.json.psi.JsonFile;
import com.intellij.json.psi.JsonObject;
import com.intellij.modcommand.ActionContext;
import com.intellij.modcommand.ModCommand;
import com.intellij.modcommand.ModCommandQuickFix;
import com.intellij.modcommand.ModUpdateFileText;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.util.TextRange;
import com.intellij.psi.PsiElementVisitor;
import com.intellij.psi.PsiFile;
import dev.headwind.ChanceMarker;
import dev.headwind.HeadwindCallInspection;
import dev.headwind.RestoreForecastAction;
import dev.headwind.TestSwitchAction;
import dev.headwind.StressTestAction;

/**
 * Test-only second plugin. Runs in the inspection process against disposable fixtures.
 * Markers in the separate test report prove WebStorm computed the real suggested edits.
 */
public final class PreviewTestInspection extends LocalInspectionTool implements DumbAware {
    @Override public PsiElementVisitor buildVisitor(ProblemsHolder holder, boolean isOnTheFly) {
        return new PsiElementVisitor() {
            @Override public void visitFile(PsiFile file) {
                switch (file.getName()) {
                    case "changed.headwind.json" -> {
                        checkFix(holder, file);
                        var at = context((JsonFile) file);
                        if (new StressTestAction().getPresentation(at) == null) {
                            holder.registerProblem(at.element(), "PASS — Fix a stale call before stress testing.");
                        }
                    }
                    case "harbour.headwind.json" -> checkSwitch(holder, (JsonFile) file);
                    case "restore.headwind.json" -> {
                        checkRestore(holder, (JsonFile) file, 20);
                        checkStress(holder, (JsonFile) file, 20, 100, "B", "A", "5.91");
                    }
                    case "restored.headwind.json" -> checkStress(holder, (JsonFile) file, 58, 0, "A", "B", "4.09");
                    case "three.headwind.json" -> checkStable(holder, (JsonFile) file);
                    case "same-site.headwind.json" -> checkRestore(holder, (JsonFile) file, 70);
                    case "separator.headwind.json" -> checkInvalid(holder, (JsonFile) file);
                }
            }
        };
    }

    private static boolean matches(ModCommand command, String original, String expected) {
        var edits = command.unpack().stream().filter(ModUpdateFileText.class::isInstance)
                .map(ModUpdateFileText.class::cast).toList();
        return !original.equals(expected) && edits.size() == 1
                && original.equals(edits.getFirst().oldText()) && expected.equals(edits.getFirst().newText());
    }

    private static void checkFix(ProblemsHolder holder, PsiFile file) {
        ProblemsHolder scratch = new ProblemsHolder(holder.getManager(), file, false);
        file.accept(new HeadwindCallInspection().buildVisitor(scratch, false));
        if (scratch.getResultCount() != 1) return;
        var stale = scratch.getResults().getFirst();
        if (stale.getFixes() == null || stale.getFixes().length != 1 ||
                !(stale.getFixes()[0] instanceof ModCommandQuickFix fix)) return;
        String original = file.getText();
        String expected = original.replace("\"call\": \"A\"", "\"call\": \"B\"");
        if (matches(fix.perform(file.getProject(), stale), original, expected) && file.getText().equals(original)) {
            holder.registerProblem(stale.getPsiElement(),
                    "PASS — " + fix.getName() + ". Preview changed only the call from A to B.");
        }
    }

    private static ActionContext context(JsonFile file) {
        var root = (JsonObject) file.getTopLevelValue();
        var number = root.findProperty("chancePct").getValue();
        int offset = number.getTextOffset();
        return new ActionContext(file.getProject(), file, offset, TextRange.from(offset, 0), number);
    }

    private static void checkInvalid(ProblemsHolder holder, JsonFile file) {
        var context = context(file);
        var number = context.element();
        if (new TestSwitchAction().getPresentation(context) == null
                && new RestoreForecastAction().getPresentation(context) == null
                && new StressTestAction().getPresentation(context) == null
                && new ChanceMarker().getLineMarkerInfo(number.getFirstChild()) == null) {
            holder.registerProblem(number, "PASS — Invalid note suppresses all scenario actions and the marker.");
        }
    }

    private static void checkRestore(ProblemsHolder holder, JsonFile file, int from) {
        var context = context(file);
        var action = new RestoreForecastAction();
        var presentation = action.getPresentation(context);
        if (presentation == null || !presentation.name().equals("Restore forecast at 58% — call A")) return;
        String original = file.getText();
        String expected = original.replace("\"chancePct\": " + from, "\"chancePct\": 58")
                .replace("\"call\": \"B\"", "\"call\": \"A\"");
        if (matches(action.perform(context), original, expected) && file.getText().equals(original)) {
            holder.registerProblem(context.element(), "PASS — " + presentation.name() + " from " + from
                    + "%. The analyst note is intact.");
        }
    }

    private static void checkStable(ProblemsHolder holder, JsonFile file) {
        var at = context(file);
        var marker = new ChanceMarker().getLineMarkerInfo(at.element().getFirstChild());
        if (marker != null && marker.getLineMarkerTooltip().contains("C never costs more")
                && new StressTestAction().getPresentation(at) == null) {
            holder.registerProblem(at.element(), "PASS — No stress test is offered when C always wins.");
        }
    }

    private static void checkStress(ProblemsHolder holder, JsonFile file, int from, int to,
                                    String held, String winner, String saved) {
        var at = context(file);
        var action = new StressTestAction();
        var label = action.getPresentation(at);
        String expectedLabel = "Stress-test " + held + " at " + to + "% — " + winner + " saves " + saved + " points";
        if (label == null || !expectedLabel.equals(label.name())) return;
        String original = file.getText();
        String expected = original.replace("\"chancePct\": " + from, "\"chancePct\": " + to)
                .replace("\"call\": \"" + held + "\"", "\"call\": \"" + winner + "\"");
        if (matches(action.perform(at), original, expected) && file.getText().equals(original)) {
            holder.registerProblem(at.element(), "PASS — " + label.name() + ". Forecast and note unchanged.");
        }
    }

    private static void checkSwitch(ProblemsHolder holder, JsonFile file) {
        var context = context(file);
        var number = context.element();
        var marker = new ChanceMarker().getLineMarkerInfo(number.getFirstChild());
        if (marker != null && marker.getLineMarkerTooltip().contains("0–40% B · 41–100% A")
                && marker.getLineMarkerTooltip().contains("up to 4.09 points more than B at 0%")) {
            holder.registerProblem(number, "PASS — " + marker.getLineMarkerTooltip());
        }
        if (new RestoreForecastAction().getPresentation(context) != null) return;
        var action = new TestSwitchAction();
        var presentation = action.getPresentation(context);
        if (presentation == null) return;
        String original = file.getText();
        String expected = original.replace("\"chancePct\": 58", "\"chancePct\": 40")
                .replace("\"call\": \"A\"", "\"call\": \"B\"");
        if (matches(action.perform(context), original, expected) && file.getText().equals(original)) {
            holder.registerProblem(number, "PASS — " + presentation.name() + ". Only chancePct and call change.");
        }
    }
}
