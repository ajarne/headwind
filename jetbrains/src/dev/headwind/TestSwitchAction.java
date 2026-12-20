package dev.headwind;

/** Rehearse the nearest alternate call without changing the model forecast. */
public final class TestSwitchAction extends ScenarioAction {
    @Override public String getFamilyName() { return "Test the nearest Headwind switch"; }
    @Override Scenario target(HeadwindCallInspection.Card card) {
        int p = RouteScore.nearestSwitch(card.routes(), card.chance());
        if (p < 0) return null;
        return new Scenario(p, "Test the nearest switch at " + p + "% — call " + RouteScore.best(card.routes(), p).site());
    }
}
