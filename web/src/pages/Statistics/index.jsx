import { safeSessionStorage } from '../../utils/safeStorage.js';
import { useMemo, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { Trans } from '@lingui/react/macro';
import { StatisticsView } from './components/StatisticsView';
import './Statistics.css';
import {
  normalizeStatisticsSourceSelection,
  parseStatisticsProfileRouteParams,
} from './utils/statisticsRoute';

// Statistics entry page: merges deep-link context with transient session hints.
// Route params stay canonical for profile source/name, while session state can
// carry extra one-off UI context like the current shot source and detail tab.
export function StatisticsPage() {
  const { params } = useRoute();
  const [sessionInitialContext] = useState(() => {
    try {
      const raw = safeSessionStorage.getItem('statsInitialContext');
      if (raw) {
        safeSessionStorage.removeItem('statsInitialContext');
        return JSON.parse(raw);
      }
    } catch {
      // ignore
    }
    return null;
  });
  const routeInitialContext = useMemo(() => parseStatisticsProfileRouteParams(params), [params]);
  const initialContext = useMemo(() => {
    const sessionContext = sessionInitialContext || {};
    const legacySource = normalizeStatisticsSourceSelection(sessionContext.source, '');
    const baseContext = {
      ...sessionContext,
      shotSource: normalizeStatisticsSourceSelection(
        sessionContext.shotSource || legacySource,
        'gaggimate',
      ),
      profileSource: normalizeStatisticsSourceSelection(
        sessionContext.profileSource || legacySource,
        'gaggimate',
      ),
    };
    baseContext.source = baseContext.profileSource;

    if (!routeInitialContext) return baseContext;

    return {
      ...baseContext,
      ...routeInitialContext,
      profileSource: routeInitialContext.source,
      source: routeInitialContext.source,
    };
  }, [routeInitialContext, sessionInitialContext]);

  return (
    <div className='statistics-page flex min-h-full flex-col'>
      <div className='mb-4 flex shrink-0 flex-row items-center gap-2'>
        <h2 className='flex-grow text-2xl font-bold tracking-tight'>
          <Trans>Statistics</Trans>
        </h2>
      </div>

      {/* Flex column so the empty state can share the leftover
          viewport height (flex:1) instead of a fixed min-height;
          with results the page simply grows and scrolls. */}
      <div className='flex min-h-0 w-full flex-1 flex-col'>
        <StatisticsView initialContext={initialContext} />
      </div>
    </div>
  );
}
