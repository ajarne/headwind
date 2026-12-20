import { lazy, Suspense, useEffect } from 'react';
import { loadIndex, loadRecord } from './data/load';
import { Barb } from './map/symbols';
import { Forecast } from './pages/Forecast';
import { format, useLink, type Link } from './state/link';
import { useLoaded } from './state/useLoaded';
import { known } from './state/useMatch';
import { Trouble } from './ui/Trouble';

const Briefing = lazy(() => import('./pages/Briefing').then((m) => ({ default: m.Briefing })));
const Record = lazy(() => import('./pages/Record').then((m) => ({ default: m.Record })));

const PAGES: { page: Link['page']; name: string }[] = [
  { page: 'forecast', name: 'Forecast' },
  { page: 'briefing', name: 'Briefing' },
  { page: 'record', name: 'Track record' },
];

export function App() {
  const [wanted, go] = useLink();
  const index = useLoaded('index', loadIndex);
  const record = useLoaded('record', loadRecord);
  const link = index.value ? known(index.value, wanted) : wanted;

  useEffect(() => {
    document.title = link.page === 'forecast' ? 'Headwind' : `${PAGES.find((p) => p.page === link.page)!.name}, Headwind`;
    scrollTo(0, 0);
  }, [link.page]);

  return (
    <div className={`app on-${link.page}`}>
      <header className="masthead">
        <a className="brand" href={format({ ...link, page: 'forecast' })}>
          <Barb />
          Headwind
        </a>
        <nav aria-label="Pages">
          {PAGES.map(({ page, name }) => (
            <a key={page} href={format({ ...link, page })} aria-current={link.page === page ? 'page' : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <p className="tagline">A weather forecast for VALORANT rounds</p>
      </header>
      {index.error ? (
        <Trouble what="Headwind has no data to forecast from." error={index.error} retry={index.retry} />
      ) : (
        index.value && (
          <Suspense>
            {link.page === 'record' ? (
              <Record maps={index.value.maps.map((m) => m.id)} record={record.value} error={record.error} retry={record.retry} />
            ) : link.page === 'briefing' ? (
              <Briefing index={index.value} link={link} go={go} />
            ) : (
              <Forecast index={index.value} record={record.value} link={link} go={go} />
            )}
          </Suspense>
        )
      )}
    </div>
  );
}
