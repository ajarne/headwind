package dev.headwind;

import java.util.List;
import java.util.Locale;

/** Integer units match the exported route scores. Leave rounding until display. */
record RouteScore(String site, int absent, int present) {
    long weighted(int chancePct) {
        return absent * (100L - chancePct) + present * (long) chancePct;
    }

    static RouteScore best(List<RouteScore> routes, int chancePct) {
        RouteScore first = routes.getFirst();
        for (RouteScore route : routes) {
            if (route.weighted(chancePct) < first.weighted(chancePct)) first = route;
        }
        return first;
    }

    /** Lowest probability wins when the nearest two switch points are equally far away. */
    static int nearestSwitch(List<RouteScore> routes, int from) {
        String current = best(routes, from).site();
        for (int delta = 1; delta <= 100; delta++) {
            for (int chance : new int[]{from - delta, from + delta}) {
                if (chance >= 0 && chance <= 100 && !best(routes, chance).site().equals(current)) return chance;
            }
        }
        return -1;
    }

    static String bands(List<RouteScore> routes) {
        var summary = new StringBuilder();
        int start = 0;
        String site = best(routes, 0).site();
        for (int p = 1; p <= 101; p++) {
            String next = p <= 100 ? best(routes, p).site() : "";
            if (next.equals(site)) continue;
            if (!summary.isEmpty()) summary.append(" · ");
            summary.append(start);
            if (p - 1 != start) summary.append("–").append(p - 1);
            summary.append("% ").append(site);
            start = p;
            site = next;
        }
        return summary.toString();
    }

    /** Extra cost of committing to this route if the setup chance changes. */
    record Gap(int chance, RouteScore better, long extra) {
        String points() { return display(extra); }
    }

    private Gap gapAt(List<RouteScore> routes, int chance) {
        RouteScore winner = best(routes, chance);
        return new Gap(chance, winner, weighted(chance) - winner.weighted(chance));
    }

    Gap largestGap(List<RouteScore> routes) {
        // Each pairwise cost difference is linear. Its maximum lies at an
        // endpoint, so the largest difference across all competitors does too.
        Gap absent = gapAt(routes, 0);
        Gap present = gapAt(routes, 100);
        return absent.extra() >= present.extra() ? absent : present;
    }

    private static String display(long value) {
        return String.format(Locale.ROOT, "%.2f", value / 10000.0);
    }

    String points(int chancePct) { return display(weighted(chancePct)); }
}
