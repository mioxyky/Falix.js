import './globals.css';

export const metadata = {
  title: 'Falix.js — Le panel pour vos bots',
  description: 'Découvrez et installez Falix.js, le panel web pour vos bots Discord.',
  icons: '/assets/logo.svg'
};

export default function RootLayout({ children }) {
  return <html lang="fr"><body>{children}</body></html>;
}
