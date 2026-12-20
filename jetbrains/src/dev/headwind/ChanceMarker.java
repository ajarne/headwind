package dev.headwind;

import com.intellij.codeInsight.daemon.LineMarkerInfo;
import com.intellij.codeInsight.daemon.LineMarkerProviderDescriptor;
import com.intellij.icons.AllIcons;
import com.intellij.json.psi.JsonNumberLiteral;
import com.intellij.openapi.editor.markup.GutterIconRenderer;
import com.intellij.openapi.project.DumbAware;
import com.intellij.psi.PsiElement;

/** A compact route comparison next to the adjustable percentage, even when the call is valid. */
public final class ChanceMarker extends LineMarkerProviderDescriptor implements DumbAware {
    @Override public String getName() { return "Headwind setup chance ranges"; }

    @Override public LineMarkerInfo<?> getLineMarkerInfo(PsiElement leaf) {
        if (leaf.getFirstChild() != null || !(leaf.getParent() instanceof JsonNumberLiteral number)) return null;
        var card = HeadwindCallInspection.forChance(number);
        if (card == null) return null;
        var route = card.best();
        var gap = route.largestGap(card.routes());
        String risk = gap.extra() == 0 ? route.site() + " never costs more than the alternatives."
                : "Sticking with " + route.site() + " can cost up to " + gap.points() + " points more than "
                        + gap.better().site() + " at " + gap.chance() + "%.";
        String summary = "Headwind — " + RouteScore.bands(card.routes())
                + ". At " + card.chance() + "%, call " + route.site()
                + " (" + route.points(card.chance()) + " points). " + risk;
        return new LineMarkerInfo<>(leaf, leaf.getTextRange(), AllIcons.General.Information, ignored -> summary,
                null, GutterIconRenderer.Alignment.LEFT, () -> summary);
    }
}
