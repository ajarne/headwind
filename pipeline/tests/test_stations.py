import numpy as np

from headwind import stations


def test_wires_span_the_corridor_from_wall_to_wall(two_rooms):
    t = two_rooms
    corridor = (t.xs > 22) & (t.xs < 29)
    lines = stations.wires(t, corridor)
    length = np.hypot(lines[:, 2] - lines[:, 0], lines[:, 3] - lines[:, 1]) / 2
    assert len(lines) and (np.abs(length - 4) < 1).all()  # the corridor is 4 m wide


def test_a_wire_hangs_where_a_defender_can_wait(two_rooms):
    """Only the southern edge of the corridor is in reach before the barrier drops, so a line across its middle is not."""
    t = two_rooms
    edge = (t.xs > 22) & (t.xs < 29) & (t.ys == t.ys[(t.xs > 22) & (t.xs < 29)].max())
    assert edge.any() and not len(stations.wires(t, edge))


def test_a_late_crossing_is_counted_at_the_right_time(two_rooms):
    """Somebody walks through the corridor 50 s after the barrier dropped. Small integers used to overflow at 32 s."""
    cells = np.full((1, 5, 220, 2), 65535, np.uint16)
    x = np.clip(80 + 2.0 * (np.arange(220) - 80), 20, 190)  # quarter metres, sets off at step 80
    cells[0, 0, :, 0], cells[0, 0, :, 1] = x, 44
    line = np.array([[80.0, 18, 80.0, 26]], np.float32)  # x = 40 m in half-metre cells
    when = stations.crossings(cells, np.full((1, 5), 220, np.int64), np.array([219]), line)
    assert when.dtype == np.int16
    assert stations.seconds(when)[0, 0] == 60.0


def test_crossings_after_the_first_fight_do_not_count(two_rooms):
    cells = np.full((1, 5, 220, 2), 65535, np.uint16)
    cells[0, 0, :, 0], cells[0, 0, :, 1] = np.arange(220), 44
    line = np.array([[50.0, 18, 50.0, 26]], np.float32)
    dead = np.full((1, 5), 220, np.int64)
    assert stations.crossings(cells, dead, np.array([219]), line)[0, 0] == 100
    assert stations.crossings(cells, dead, np.array([60]), line)[0, 0] == 30000


def test_real_wires_run_from_wall_to_wall_whatever_the_aim(two_rooms):
    """Cypher stands in the corridor and looks at its north wall at an angle. The wire goes straight across."""
    stood, aim = np.array([[46.0, 22.0], [46.0, 22.0], [10.0, 22.0]]), np.array([[0.5, -0.8], [0.0, 1.0], [-1.0, 0.0]])
    lines = stations.strung(two_rooms, stood, aim)
    assert len(lines) == 2  # the left room is wider than any wire
    for x0, y0, x1, y1 in lines:
        assert abs(x1 - x0) <= 1 and abs(abs(y1 - y0) - 4) <= 1
