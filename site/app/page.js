import InstallCommands from './install-commands';

export default function Home() {
  return <>
    <header className="header"><div className="nav wrap">
      <a className="brand" href="#" aria-label="Falix.js, accueil"><img src="/assets/logo.svg" alt="" /><span>Falix.js</span></a>
      <nav aria-label="Navigation principale">
        <a href="#fonctionnalites">Fonctionnalités</a><a href="#installation">Installation</a>
      </nav>
    </div></header>
    <main>
      <section className="hero"><div className="wrap">
        <div className="intro">
          <div className="eyebrow"><span className="dot"></span> PANEL WEB AUTOHÉBERGÉ</div>
          <h1>Vos bots, sous contrôle<span>.</span></h1>
          <p>Hébergez et gérez vos bots Discord depuis un seul panel web. Console en direct, fichiers et variables réunis dans une interface simple.</p>
          <div className="actions"><a className="primary" href="#installation">Installer Falix.js <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg></a>
          <a className="secondary" href="https://github.com/mioxyky/Falix.js"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.77-.24.77-.54v-2.1c-3.12.68-3.78-1.32-3.78-1.32-.51-1.3-1.24-1.65-1.24-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.64 1.22 3.28.93.1-.73.39-1.22.71-1.5-2.5-.28-5.12-1.25-5.12-5.55 0-1.23.44-2.23 1.16-3.02-.12-.29-.5-1.43.11-2.98 0 0 .95-.3 3.08 1.15a10.7 10.7 0 0 1 5.6 0c2.14-1.45 3.08-1.15 3.08-1.15.61 1.55.23 2.69.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.31-2.63 5.26-5.14 5.54.4.35.76 1.03.76 2.08v3.08c0 .3.2.65.78.54A11.2 11.2 0 0 0 12 .8Z"/></svg>GitHub</a></div>
        </div>
        <figure className="preview" id="apercu">
          <div className="windowbar"><div className="lights" aria-hidden="true"><i></i><i></i><i></i></div><span>Falix.js · Aperçu du panel</span><div className="bar-spacer"></div></div>
          <img src="/assets/panel.png" alt="Panel Falix.js en thème sombre, avec la liste des bots et l’éditeur de fichiers" />
        </figure>
      </div></section>
      <section className="section wrap" id="fonctionnalites">
        <div className="section-label">LE PANEL</div><h2>Tout au même endroit</h2>
        <div className="cards">
          <article><span className="icon" aria-hidden="true">›_</span><h3>Console en direct</h3><p>Suivez les logs et envoyez des commandes à vos bots.</p></article>
          <article><span className="icon" aria-hidden="true">▤</span><h3>Gestion des fichiers</h3><p>Modifiez et organisez vos fichiers depuis le navigateur.</p></article>
          <article><span className="icon" aria-hidden="true">⚙</span><h3>Gestion des bots</h3><p>Importez vos projets JavaScript ou Python et pilotez leur démarrage.</p></article>
        </div>
      </section>
      <section className="section install" id="installation"><div className="wrap">
        <div className="section-label">DÉMARRAGE</div><h2>Installer Falix.js</h2>
        <p>Avec Docker et Docker Compose installés, lancez ces commandes dans votre terminal.</p>
        <InstallCommands />
        <p className="note">Ouvrez ensuite <a href="http://localhost:3000">http://localhost:3000</a> sur la machine qui héberge le panel.</p>
      </div></section>
    </main>
    <footer className="wrap"><a className="brand" href="#"><img src="/assets/logo.svg" alt="" />Falix.js</a><a href="https://github.com/mioxyky/Falix.js">Code source ↗</a></footer>
  </>;
}
