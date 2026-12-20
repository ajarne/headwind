package dev.headwind;

/** Undo a scenario after taking notes without reverting the analyst's other edits. */
public final class RestoreForecastAction extends ScenarioAction {
    @Override public String getFamilyName() { return "Restore the Headwind forecast"; }
    @Override Scenario target(HeadwindCallInspection.Card card) {
        int p = card.forecast();
        return new Scenario(p, "Restore forecast at " + p + "% — call " + RouteScore.best(card.routes(), p).site());
    }
}
