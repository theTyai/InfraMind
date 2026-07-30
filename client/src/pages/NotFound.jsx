import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "../components/ui";

export default function NotFound() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <EmptyState
        icon={<Compass />}
        title="Page not found"
        body="The page you were looking for does not exist or has moved."
        action={
          <div className="row">
            <Link to="/" className="btn">
              Home
            </Link>
            <Link to="/app" className="btn btn-primary">
              Open workspace
            </Link>
          </div>
        }
      />
    </div>
  );
}
