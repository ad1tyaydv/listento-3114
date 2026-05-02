import { Route, Switch } from "wouter";
import Index from "./pages/index";
import Room from "./pages/room";
import { AgentFeedback, RunableBadge } from "@runablehq/website-runtime";

function App() {
  return (
    <>
      <Switch>
        <Route path="/" component={Index} />
        <Route path="/room/:id" component={Room} />
      </Switch>
      {import.meta.env.DEV && <AgentFeedback />}
      {<RunableBadge />}
    </>
  );
}

export default App;
