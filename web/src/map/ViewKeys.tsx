import type { RefObject } from 'react';
import { heat as heatInk, onHeat, onStorm, OPERATOR_SCALE, RAIN, storm } from '../scene/palette';

import type { MapHandle } from './MapView';

/** The two forecasts one can paint on the map. */
type Painted = 'contact' | 'operator';

interface Layers {
  storm: boolean;
  people: boolean;
}

interface Props {
  view: RefObject<MapHandle | null>;
  layers: Layers;
  onLayers: (layers: Layers) => void;
  field: Painted;
  people: string;
  /** do we attack? The forecast is about the attackers either way. */
  attacking: boolean;
}

const CONTACT = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4];
const LINES = [0.1, 0.25, 0.5, 0.75, 1];

/** Colour scale of whatever is painted on the map. */
export function Scale({ field }: { field: Painted }) {
  const steps = field === 'operator' ? LINES.map((p) => [p, p * OPERATOR_SCALE] as const) : CONTACT.map((p) => [p, p] as const);
  return (
    <span className="scale" aria-hidden="true">
      {steps.map(([p, paint]) => (
        <span
          key={p}
          className={paint >= RAIN ? 'rain' : undefined}
          style={{ backgroundColor: storm(paint), color: onStorm(paint) }}
        >
          {Math.round(p * 100)}
        </span>
      ))}
    </span>
  );
}

/** Legend and view buttons in one: every entry explains a layer and switches it. */
export function ViewKeys({ view, layers, onLayers, field, people, attacking }: Props) {
  return (
    <div className="keys">
      <fieldset>
        <legend className="sr">On the map</legend>
        <label>
          <input type="checkbox" checked={layers.storm} onChange={(e) => onLayers({ ...layers, storm: e.target.checked })} />
          <span>
            {field === 'operator'
              ? 'Operators with a clear line here, in %'
              : `Chance that the first fight hits ${attacking ? 'you' : 'them'} within 5 s, in %`}
            <Scale field={field} />
          </span>
        </label>
        <div className="second">
          <label>
            <input type="checkbox" checked={layers.people} onChange={(e) => onLayers({ ...layers, people: e.target.checked })} />
            <span>
              <span className="streak" aria-hidden="true" /> {people}
            </span>
          </label>
          <Turns view={view} />
        </div>
      </fieldset>
    </div>
  );
}

function Turns({ view }: Pick<Props, 'view'>) {
  const scene = () => view.current?.scene;
  return (
    <div className="turns" role="group" aria-label="View">
      <button type="button" onClick={() => scene()?.turn()}>
        Turn
      </button>
      <button type="button" onClick={() => scene()?.tilt(scene()!.tilted > 0.15 ? 0 : 0.62)}>
        Tilt
      </button>
      <button type="button" onClick={() => scene()?.reset()}>
        Reset
      </button>
    </div>
  );
}

const SHARES = [0.1, 0.25, 0.5, 0.75, 1];
/** One player cannot be everywhere: shares of an Operator are drawn twice as dark. */
export const GUN_SCALE = 2;

interface HeatLayers {
  heat: boolean;
  marks: boolean;
  kills: boolean;
}

/** The same for the utility map: how often as heat, each use as a dot. */
export function HeatKeys({
  view,
  layers,
  onLayers,
  heat,
  marks,
  kills,
  streaks,
}: Pick<Props, 'view'> & {
  layers: HeatLayers;
  onLayers: (layers: HeatLayers) => void;
  heat: string;
  marks: string;
  kills: string | undefined;
  /** are the marks people on the move? */
  streaks: boolean;
}) {
  return (
    <div className="keys">
      <fieldset>
        <legend className="sr">On the map</legend>
        <label>
          <input type="checkbox" checked={layers.heat} onChange={(e) => onLayers({ ...layers, heat: e.target.checked })} />
          <span>
            {heat}
            <span className="scale" aria-hidden="true">
              {SHARES.map((p) => (
                <span key={p} style={{ backgroundColor: heatInk(p), color: onHeat(p) }}>
                  {Math.round((streaks ? p / GUN_SCALE : p) * 100)}
                </span>
              ))}
            </span>
          </span>
        </label>
        <div className="second">
          <label>
            <input type="checkbox" checked={layers.marks} onChange={(e) => onLayers({ ...layers, marks: e.target.checked })} />
            <span>
              <span className={streaks ? 'streak' : 'speck'} aria-hidden="true" /> {marks}
            </span>
          </label>
          {kills && (
            <label>
              <input type="checkbox" checked={layers.kills} onChange={(e) => onLayers({ ...layers, kills: e.target.checked })} />
              <span>
                <span className="arrow" aria-hidden="true" /> {kills}
              </span>
            </label>
          )}
          <Turns view={view} />
        </div>
      </fieldset>
    </div>
  );
}
