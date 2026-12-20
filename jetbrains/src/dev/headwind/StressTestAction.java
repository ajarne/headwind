package dev.headwind;

/** Rehearse the chance at which keeping the current route costs the most extra. */
public final class StressTestAction extends ScenarioAction {
    @Override public String getFamilyName() { return "Stress-test the Headwind call"; }

    @Override Scenario target(HeadwindCallInspection.Card card) {
        var route = card.best();
        var gap = route.largestGap(card.routes());
        if (gap.extra() == 0) return null;
        return new Scenario(gap.chance(), "Stress-test " + route.site() + " at " + gap.chance()
                + "% — " + gap.better().site() + " saves " + gap.points() + " points");
    }
}
