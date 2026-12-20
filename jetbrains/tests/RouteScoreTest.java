package dev.headwind;

import java.util.List;
import java.util.Random;

/** Brute-force checks with an independent, integer slope/intercept formulation of route cost. */
public final class RouteScoreTest {
    private static List<RouteScore> routes(Random random, int count) {
        return java.util.stream.IntStream.range(0, count).mapToObj(index -> {
            int absent = random.nextInt(10001);
            int extra = new int[] {0, 1000, 3000}[random.nextInt(3)];
            return new RouteScore("ABC".substring(index, index + 1), absent, absent + extra);
        }).toList();
    }

    private static void expect(boolean holds) {
        if (!holds) throw new AssertionError("Unexpected route score, switch or tie");
    }

    public static void main(String[] args) {
        var harbour = List.of(new RouteScore("A", 4851, 4851), new RouteScore("B", 4442, 5442));
        expect(RouteScore.bands(harbour).equals("0–40% B · 41–100% A"));
        expect(RouteScore.nearestSwitch(harbour, 58) == 40);
        expect(RouteScore.nearestSwitch(harbour, 20) == 41);
        expect(RouteScore.best(harbour, 20).points(20).equals("46.42"));
        var tie = List.of(new RouteScore("C", 3700, 3700), new RouteScore("B", 2200, 5200));
        expect(RouteScore.best(tie, 50).site().equals("C"));
        expect(RouteScore.best(tie.reversed(), 50).site().equals("B"));
        expect(RouteScore.nearestSwitch(List.of(harbour.getFirst(), harbour.getFirst()), 0) == -1);

        // The middle site wins at 65%. Its nearest switch leads to C at 76%,
        // but the most expensive mistake is ignoring A at the opposite end.
        var cross = List.of(new RouteScore("A", 1000, 4000), new RouteScore("B", 2000, 3000),
                new RouteScore("C", 2750, 2750));
        expect(RouteScore.nearestSwitch(cross, 65) == 76);
        var gap = RouteScore.best(cross, 65).largestGap(cross);
        expect(gap.chance() == 0 && gap.better().site().equals("A") && gap.points().equals("10.00"));
        var equal = List.of(new RouteScore("A", 2000, 5000), new RouteScore("B", 2600, 3600),
                new RouteScore("C", 3000, 3000));
        expect(RouteScore.best(equal, 35).largestGap(equal).chance() == 0);
        var tieOnly = List.of(new RouteScore("A", 3000, 4000), new RouteScore("B", 3000, 3000));
        expect(RouteScore.nearestSwitch(tieOnly, 10) == 0);
        expect(RouteScore.best(tieOnly, 10).largestGap(tieOnly).extra() == 0);
        Random random = new Random(20261220);
        for (int i = 0; i < 1000; i++) {
            var routes = routes(random, 2 + i % 2);
            int[] winners = new int[101];
            for (int p = 0; p <= 100; p++) {
                long minimum = Long.MAX_VALUE;
                for (int n = 0; n < routes.size(); n++) {
                    var route = routes.get(n);
                    long price = 100L * route.absent() + (long) p * (route.present() - route.absent());
                    if (price < minimum) {
                        winners[p] = n;
                        minimum = price;
                    }
                }
                expect(routes.get(winners[p]) == RouteScore.best(routes, p));
            }
            // Compute a second answer by exhaustively comparing each route to
            // every winner. Slopes in this schema are whole hundredths per percent.
            for (RouteScore held : routes) {
                int worst = 0;
                long extra = -1;
                for (int p = 0; p <= 100; p++) {
                    var best = routes.get(winners[p]);
                    long diff = held.absent() - best.absent()
                            + p * ((held.present() - held.absent()) / 100 - (best.present() - best.absent()) / 100);
                    if (diff > extra) {
                        extra = diff;
                        worst = p;
                    }
                }
                var answer = held.largestGap(routes);
                expect(answer.extra() == extra * 100 && answer.chance() == worst);
                expect(answer.better() == routes.get(winners[worst]));
            }
            int from = random.nextInt(101);
            int nearest = -1;
            for (int p = 0; p <= 100; p++) {
                if (winners[p] != winners[from] && (nearest < 0 || Math.abs(p - from) < Math.abs(nearest - from))) {
                    nearest = p;
                }
            }
            expect(nearest == RouteScore.nearestSwitch(routes, from));
        }
        System.out.println("PASS   101,000 route choices, 1,000 switch points, 2,500 full cost sweeps and fixed tie and boundary cases");
    }
}
