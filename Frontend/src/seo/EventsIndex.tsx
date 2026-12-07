import EventTrackerPage from '../app/Events/EventTrackerPage';
import type { PageData } from '../../../shared/seo/metadata';

export default function EventsIndex({ initialData: _initialData }: { initialData?: PageData }) {
    return <EventTrackerPage />;
}
