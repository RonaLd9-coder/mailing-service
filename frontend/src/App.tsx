import { SessionBootstrap } from './components/layout/SessionBootstrap';
import { AppRouter } from './routes/AppRouter';

export function App() {
  return (
    <SessionBootstrap>
      <AppRouter />
    </SessionBootstrap>
  );
}
