package dev.headwind;

import com.intellij.json.psi.JsonElementGenerator;
import com.intellij.json.psi.JsonNumberLiteral;
import com.intellij.json.psi.JsonStringLiteral;
import com.intellij.modcommand.ActionContext;
import com.intellij.modcommand.ModPsiUpdater;
import com.intellij.modcommand.Presentation;
import com.intellij.modcommand.PsiUpdateModCommandAction;
import com.intellij.openapi.project.DumbAware;

/** Re-read the current card at invocation time. Only the assumption and derived site may change. */
abstract class ScenarioAction extends PsiUpdateModCommandAction<JsonNumberLiteral> implements DumbAware {
    ScenarioAction() { super(JsonNumberLiteral.class); }

    record Scenario(int chance, String label) {}
    abstract Scenario target(HeadwindCallInspection.Card card);

    private record Plan(Scenario step, String site, JsonStringLiteral call) {}

    private Plan plan(JsonNumberLiteral chance) {
        var card = HeadwindCallInspection.forChance(chance);
        if (card == null || !card.best().site().equals(card.call().getValue())) return null;
        Scenario other = target(card);
        if (other == null || other.chance() == card.chance()) return null;
        return new Plan(other, RouteScore.best(card.routes(), other.chance()).site(), card.call());
    }

    @Override protected Presentation getPresentation(ActionContext context, JsonNumberLiteral element) {
        Plan next = plan(element);
        return next == null ? null : Presentation.of(next.step().label());
    }

    @Override protected void invoke(ActionContext context, JsonNumberLiteral element, ModPsiUpdater updater) {
        Plan next = plan(element);
        if (next == null) return;
        var generator = new JsonElementGenerator(context.project());
        if (!next.site().equals(next.call().getValue())) {
            next.call().replace(generator.createStringLiteral(next.site()));
        }
        element.replace(generator.createValue(Integer.toString(next.step().chance())));
    }
}
