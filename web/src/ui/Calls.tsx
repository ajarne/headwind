import type { ReactNode } from 'react';
import type { MapMeta } from '../data/types';
import type { Switch } from '../engine/decide';
import type { Ground } from '../engine/ground';
import { directions } from '../engine/legs';
import type { Expected } from '../engine/picks';
import { Sign } from '../map/symbols';
import { easiest, type Plan, type Way } from '../state/usePlan';
import { article, capital, clock, forecast, list, percent } from './format';
import { phrase, whereabouts } from './outlook';

/** "Go C through C Long", and what one needs to know to do it. `gone` is a setup that turned out to be missing. */
export function call(ground: Ground, way: Way, site: string, gone?: Expected): { go: string; when: string } {
  const { walk, usual, crossed } = way;
  const steps = directions(ground, walk.path, site);
  const through = steps.flatMap((s) => s.zone ?? []);
  const leave = steps[0]!.at;
  const [met] = crossed.filter((s) => s !== gone);
  return {
    go: `Go ${site}${through.length ? ` through ${list(through.slice(-2))}` : ''}.`,
    when: `${leave ? `Leave at ${clock(leave)}, on` : 'Right away, on'} site at ${clock(walk.arrive)}. ${
      met ? `On the way: ${phrase(met)}, ${forecast(met.chance)}` : 'Nothing likely stands in the way'
    }. ${percent(walk.chance)} contact${usual === null ? '' : `, ${percent(usual)} on the usual ways`}.`,
  };
}

/** "No wall?", "A Turret at C Window?": the question that decides between two calls. */
export function question({ setup: s, when }: Switch): string {
  const what = s.kind === 'wall' ? 'wall' : `${s.label} ${whereabouts(s)}`;
  return when === 'missing' ? `No ${what}?` : `${capital(s.kind === 'wall' ? what : `${article(s.label)} ${what}`)}?`;
}

/** The whole second line: "No wall? Go A through A Lobby and A Sewer." */
export const instead = (ground: Ground, ways: Way[], turn: Switch) =>
  `${question(turn)} ${call(ground, ways[turn.site]!, ground.meta.sites[turn.site]!.site).go}`;

interface Props {
  ground: Ground;
  plan: Plan;
  /** the setup that would change the call */
  turn: Switch | null;
  /** is there tape of them? */
  tape: boolean;
  onSite: (site: number) => void;
}

/** What to do about it: the call, and the one thing that would change it. */
export function Calls({ ground, plan, turn, tape, onSite }: Props) {
  const { ways, site, error } = plan;
  if (error) return null; // the section about the way in says what is wrong
  const names = ground.meta.sites.map((s) => s.site);
  const best = ways ? easiest(ways) : -1;
  return (
    <div className="advice" aria-busy={!ways}>
      {!ways ? (
        <Row letter="…" title="Planning the way in." text="Every place on the map, every half second." />
      ) : (
        <>
          <Option ground={ground} way={ways[best]!} name={names[best]!} on={site === best} onPick={() => onSite(best)} />
          {turn && (
            <Option
              ground={ground}
              way={ways[turn.site]!}
              name={names[turn.site]!}
              turn={turn}
              on={site === turn.site}
              onPick={() => onSite(turn.site)}
            />
          )}
          {!turn && tape && <p className="quiet firm">No single setup of theirs changes that call.</p>}
        </>
      )}
    </div>
  );
}

function Option({
  ground,
  way,
  name,
  turn,
  on,
  onPick,
}: {
  ground: Ground;
  way: Way;
  name: string;
  turn?: Switch;
  on: boolean;
  onPick: () => void;
}) {
  const { go, when } = call(ground, way, name, turn?.when === 'missing' ? turn.setup : undefined);
  return <Row letter={name} title={turn ? `${question(turn)} ${go}` : go} text={when} on={on} onPick={onPick} />;
}

function Row({
  letter,
  title,
  text,
  on = false,
  onPick,
}: {
  letter: ReactNode;
  title: string;
  text: string;
  on?: boolean;
  onPick?: () => void;
}) {
  const inside = (
    <>
      <span className="letter">{letter}</span>
      <span>
        <strong>{title}</strong>
        <span>{text}</span>
      </span>
    </>
  );
  return onPick ? (
    <button type="button" className="call" aria-pressed={on} onClick={onPick}>
      {inside}
    </button>
  ) : (
    <p className="call">{inside}</p>
  );
}

/** The same for a defence: the one passage worth listening to. */
export function Listen({ meta, onString }: { meta: MapMeta; onString: () => void }) {
  const [best] = meta.stations;
  if (!best) return null;
  const early = best.lead === null ? '' : `, typically ${Math.round(best.lead)} seconds before they reach a site`;
  return (
    <div className="advice listen">
      <Row
        letter={<Sign kind="trap" size={20} />}
        title={`Listen at ${best.name}.`}
        text={`A wire there notices ${percent(best.catches)} of all attacks before the first shot${early}. No other line on this map notices more.`}
        onPick={onString}
      />
    </div>
  );
}
