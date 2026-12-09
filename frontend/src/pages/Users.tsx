import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { api, type Developer, type Project } from "../api/client";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Chip } from "../components/Chip";
import { useToast } from "../components/Toast";
import { errorMessage } from "../lib/errors";

function ProjectAccessCard({
  project,
  developers,
  saving,
  onSave,
}: {
  project: Project;
  developers: Developer[];
  saving: boolean;
  onSave: (developerIds: string[]) => void;
}) {
  const currentIds = developers
    .filter((developer) => developer.assigned_project_ids.includes(project.id))
    .map((developer) => developer.id)
    .sort();
  const [selectedIds, setSelectedIds] = useState<string[]>(currentIds);

  useEffect(() => setSelectedIds(currentIds), [project.id, developers]);

  const sortedSelection = [...selectedIds].sort();
  const changed =
    sortedSelection.length !== currentIds.length ||
    sortedSelection.some((id, index) => id !== currentIds[index]);

  return (
    <Card className="access-project-card" pad>
      <div className="access-project-card__head">
        <div>
          <h3>{project.name}</h3>
          <p>Choose which developers can view this project and its backlog.</p>
        </div>
        <Chip tone="outline">{selectedIds.length} assigned</Chip>
      </div>
      {developers.length ? (
        <fieldset className="access-list" disabled={saving}>
          <legend>Developer access</legend>
          {developers.map((developer) => (
            <label key={developer.id} className="access-person">
              <input
                type="checkbox"
                checked={selectedIds.includes(developer.id)}
                onChange={(event) =>
                  setSelectedIds((previous) =>
                    event.target.checked
                      ? [...previous, developer.id]
                      : previous.filter((id) => id !== developer.id),
                  )
                }
              />
              <span>
                <strong>{developer.name || developer.email}</strong>
                <small>{developer.email}</small>
                <small>
                  {developer.assigned_project_ids.length} project
                  {developer.assigned_project_ids.length === 1 ? "" : "s"}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="muted-small">
          Developers create their own accounts from the sign-in page and appear here for assignment.
        </p>
      )}
      <div className="access-project-card__foot">
        <span className="muted-small">Product Owners see projects they own.</span>
        <Button
          size="sm"
          variant="primary"
          loading={saving}
          disabled={!changed}
          onClick={() => onSave(selectedIds)}
        >
          Save access
        </Button>
      </div>
    </Card>
  );
}

export default function Users() {
  const auth = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const developersQuery = useQuery({
    queryKey: ["developers"],
    queryFn: api.developers,
    enabled: auth.canManage,
  });
  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: api.projects,
    enabled: auth.canManage,
  });

  const saveAccess = useMutation({
    mutationFn: ({ projectId, developerIds }: { projectId: string; developerIds: string[] }) =>
      api.setProjectDevelopers(projectId, developerIds),
    onSuccess: () => {
      toast({ tone: "success", title: "Project access updated", message: "Developer assignments were saved." });
      void queryClient.invalidateQueries({ queryKey: ["developers"] });
    },
    onError: (error) =>
      toast({ tone: "error", title: "Could not update access", message: errorMessage(error) }),
  });

  if (!auth.canManage) {
    return (
      <div className="page">
        <div className="container">
          <Card className="state-card" pad>
            <strong>Product Owner access required</strong>
            <p>Switch back to the Product Owner preview or sign in as a Product Owner to manage access.</p>
            <Link to="/" className="btn btn--secondary">Back to projects</Link>
          </Card>
        </div>
      </div>
    );
  }

  const developers = developersQuery.data ?? [];
  const projects = projectsQuery.data ?? [];

  return (
    <div className="page users-page">
      <div className="container">
        <div className="users-page__head">
          <div>
            <p className="eyebrow">Access management</p>
            <h1>Developer project access</h1>
            <p>Assign registered Developers to the projects and backlogs they may view.</p>
          </div>
          <Link to="/" className="btn btn--secondary">Back to projects</Link>
        </div>

        <section className="access-section">
          <div className="section-head">
            <div>
              <h2 className="section-title">Assign existing Developers</h2>
              <p>Developers create their own accounts from the sign-in page.</p>
            </div>
            <Chip tone="outline">{projects.length} projects</Chip>
          </div>
          {developersQuery.isError || projectsQuery.isError ? (
            <Card className="state-card" pad>
              <strong>Could not load access settings</strong>
              <p>{errorMessage(developersQuery.error ?? projectsQuery.error)}</p>
            </Card>
          ) : projectsQuery.isLoading || developersQuery.isLoading ? (
            <Card className="state-card" pad><strong>Loading users and projects…</strong></Card>
          ) : projects.length ? (
            <div className="access-project-list">
              {projects.map((project) => (
                <ProjectAccessCard
                  key={project.id}
                  project={project}
                  developers={developers}
                  saving={
                    saveAccess.isPending && saveAccess.variables?.projectId === project.id
                  }
                  onSave={(developerIds) =>
                    saveAccess.mutate({ projectId: project.id, developerIds })
                  }
                />
              ))}
            </div>
          ) : (
            <Card className="state-card" pad>
              <strong>No projects yet</strong>
              <p>Create a project first, then assign Developers to it here.</p>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
