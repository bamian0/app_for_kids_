// Dev-only entry for the Health preview (health.html): the real components on made-up data.
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { EmptyState, Screen, TabView, UIProvider } from '../../ui/index.ts'
import type { IconName } from '../../ui/index.ts'
import { HealthScreen } from './HealthScreen.tsx'
import { PreviewStore } from './store.tsx'
import '../../ui/global.css'
import '../screens.css'

const theme = new URLSearchParams(location.search).get('theme')
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme

function Other({ title, icon }: { title: string; icon: IconName }) {
  return (
    <Screen title={title}>
      <EmptyState icon={icon} title="Same as today" message="This preview only has the new Health tab." />
    </Screen>
  )
}

function App() {
  const [tab, setTab] = useState('health')
  return (
    <PreviewStore>
      <UIProvider>
        <TabView
          selected={tab}
          onSelect={setTab}
          tabs={[
            { id: 'spaces', title: 'Spaces', icon: 'squareStack', root: <Other title="Spaces" icon="squareStack" /> },
            { id: 'overview', title: 'Overview', icon: 'chartBar', root: <Other title="Overview" icon="chartBar" /> },
            { id: 'health', title: 'Health', icon: 'heart', root: <HealthScreen /> },
            { id: 'goals', title: 'Goals', icon: 'target', root: <Other title="Goals" icon="target" /> },
            { id: 'friends', title: 'Friends', icon: 'person2', root: <Other title="Friends" icon="person2" /> },
          ]}
        />
      </UIProvider>
    </PreviewStore>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
