import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import {
  api,
  type Developer,
  type ManagedUser,
  type Project,
  type UserRole,
} from "../api/client";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Chip } from "../components/Chip";
import { ChevronDown } from "../components/Icons";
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
  const [developerSearch, setDeveloperSearch] = useState("");

  useEffect(() => setSelectedIds(currentIds), [project.id, developers]);

  const search = developerSearch.trim().toLocaleLowerCase();
  const filteredDevelopers = developers.filter(
    (developer) =>
      (developer.name || "").toLocaleLowerCase().includes(search) ||
      developer.email.toLocaleLowerCase().includes(search),
  );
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
        <details className="access-select">
          <summary className="access-select__trigger">
            <span>
              {selectedIds.length
                ? `${selectedIds.length} developer${selectedIds.length === 1 ? "" : "s"} selected`
                : "Select developers"}
            </span>
            <ChevronDown className="access-select__chevron" size={16} />
          </summary>
          <div className="access-select__menu">
            <input
              type="search"
              className="input access-select__search"
              aria-label="Search developers by name or email"
              placeholder="Search by name or email"
              value={developerSearch}
              onChange={(event) => setDeveloperSearch(event.target.value)}
              disabled={saving}
            />
            {filteredDevelopers.length ? (
              <fieldset className="access-list" disabled={saving}>
                <legend>Developer access</legend>
                {filteredDevelopers.map((developer) => (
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
              <p className="access-select__empty">No developers match that search.</p>
            )}
          </div>
        </details>
      ) : (
        <p className="muted-small">
          Create Developer accounts as Administrator; they will appear here for assignment.
        </p>
      )}
      <div className="access-project-card__foot">
        <span className="muted-small">Product Owners see projects they own.</span>
        <Button
          className="access-save"
          size="sm"
          variant="accent"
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

function AdminUserRow({
  user,
  saving,
  deleting,
  onSave,
  onDelete,
}: {
  user: ManagedUser;
  saving: boolean;
  deleting: boolean;
  onSave: (account: { email: string; password?: string; role: UserRole }) => void;
  onDelete: () => void;
}) {
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>(user.role);
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);

  useEffect(() => {
    setEmail(user.email);
    setPassword("");
    setRole(user.role);
  }, [user.email, user.role]);

  const changed =
    email.trim().toLowerCase() !== user.email ||
    password.length > 0 ||
    role !== user.role;

  return (
    <Card className="admin-account-row" pad>
      <div className="admin-account-row__head">
        <strong>{user.email}</strong>
        <Chip tone="outline">{user.role === "product_owner" ? "Product Owner" : "Developer"}</Chip>
      </div>
      <form
        className="admin-user-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            email: email.trim(),
            password: password || undefined,
            role,
          });
        }}
      >
        <label className="field">
          <span>Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
          />
        </label>
        <label className="field">
          <span>New password (leave blank to keep current)</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            maxLength={128}
          />
        </label>
        <label className="field">
          <span>User type</span>
          <select
            className="input"
            value={role}
            onChange={(event) => {
              if (event.target.value === "product_owner" || event.target.value === "developer") {
                setRole(event.target.value);
              }
            }}
          >
            <option value="product_owner">Product Owner</option>
            <option value="developer">Developer</option>
          </select>
        </label>
        <div className="admin-user-form__actions">
          <Button type="submit" size="sm" variant="primary" disabled={!changed} loading={saving}>
            Save changes
          </Button>
          <Button
            type="button"
            size="sm"
            variant="danger"
            disabled={saving || deleting}
            onClick={() => setDeleteConfirmationOpen(true)}
          >
            Delete account
          </Button>
        </div>
      </form>
      {deleteConfirmationOpen && (
        <div
          className="account-confirm-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setDeleteConfirmationOpen(false);
            }
          }}
        >
          <div
            className="account-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            aria-describedby="delete-account-description"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !deleting) {
                setDeleteConfirmationOpen(false);
              }
            }}
          >
            <p className="eyebrow">Account management</p>
            <h2 id="delete-account-title">
              {user.role === "product_owner"
                ? "Delete account and owned projects?"
                : "Delete this account?"}
            </h2>
            <p id="delete-account-description">
              {user.role === "product_owner" ? (
                <>
                  <strong>{user.email}</strong> and all their projects will be permanently deleted,
                  including uploaded specifications, backlogs, history, and Developer access.
                  Developer accounts will remain. This cannot be undone.
                </>
              ) : (
                <>
                  <strong>{user.email}</strong> and their project access will be permanently removed.
                  This cannot be undone.
                </>
              )}
            </p>
            <div className="account-confirm-dialog__actions">
              <Button
                type="button"
                variant="secondary"
                disabled={deleting}
                autoFocus
                onClick={() => setDeleteConfirmationOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={deleting}
                onClick={onDelete}
              >
                Delete account
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Users() {
  const auth = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [accountEmail, setAccountEmail] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountRole, setAccountRole] = useState<UserRole>("product_owner");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const accountPickerRef = useRef<HTMLDetailsElement>(null);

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
  const managedUsersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: api.managedUsers,
    enabled: auth.user?.role === "admin",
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

  const createAccount = useMutation({
    mutationFn: api.createManagedUser,
    onSuccess: (user) => {
      toast({
        tone: "success",
        title: "Account created",
        message: `${user.email} can now sign in as a ${
          user.role === "product_owner"
            ? "Product Owner"
            : user.role === "developer"
              ? "Developer"
              : "Administrator"
        }.`,
      });
      setAccountEmail("");
      setAccountPassword("");
      setSelectedAccountId(user.id);
      setAccountSearch("");
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (error) =>
      toast({ tone: "error", title: "Could not create account", message: errorMessage(error) }),
  });

  const updateAccount = useMutation({
    mutationFn: ({
      userId,
      account,
    }: {
      userId: string;
      account: { email: string; password?: string; role: UserRole };
    }) => api.updateManagedUser(userId, account),
    onSuccess: (user) => {
      toast({ tone: "success", title: "Account updated", message: `${user.email} was updated.` });
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["developers"] });
    },
    onError: (error) =>
      toast({ tone: "error", title: "Could not update account", message: errorMessage(error) }),
  });

  const deleteAccount = useMutation({
    mutationFn: api.deleteManagedUser,
    onSuccess: (_data, userId) => {
      toast({ tone: "success", title: "Account deleted", message: "The account was removed." });
      setSelectedAccountId((selectedId) => selectedId === userId ? "" : selectedId);
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["developers"] });
    },
    onError: (error) =>
      toast({ tone: "error", title: "Could not delete account", message: errorMessage(error) }),
  });

  const managedUsers = managedUsersQuery.data ?? [];
  const normalizedSearch = accountSearch.trim().toLocaleLowerCase();
  const filteredManagedUsers = managedUsers.filter(
    (user) =>
      user.name.toLocaleLowerCase().includes(normalizedSearch) ||
      user.email.toLocaleLowerCase().includes(normalizedSearch),
  );
  const selectedManagedUser = managedUsers.find((user) => user.id === selectedAccountId);

  if (auth.user?.role === "admin") {
    return (
      <div className="page users-page">
        <div className="container">
          <div className="users-page__head">
            <div>
              <p className="eyebrow">Administration</p>
              <h1>Manage user accounts</h1>
              <p>Create, update, and remove Product Owner and Developer accounts.</p>
            </div>
          </div>
          <section className="access-section">
            <div className="section-head">
              <div>
                <h2 className="section-title">Create account</h2>
                <p>Accounts can sign in as soon as they are created.</p>
              </div>
            </div>
            <Card className="admin-account-card" pad>
              <form
                className="admin-account-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  createAccount.mutate({
                    email: accountEmail.trim(),
                    password: accountPassword,
                    role: accountRole,
                  });
                }}
              >
                <label className="field">
                  <span>Email</span>
                  <input
                    className="input"
                    type="email"
                    autoComplete="email"
                    value={accountEmail}
                    onChange={(event) => setAccountEmail(event.target.value)}
                    required
                    maxLength={254}
                  />
                </label>
                <label className="field">
                  <span>Password (8+ characters)</span>
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                    required
                    minLength={8}
                    maxLength={128}
                  />
                </label>
                <label className="field">
                  <span>User type</span>
                  <select
                    className="input"
                    value={accountRole}
                    onChange={(event) => {
                      if (
                        event.target.value === "product_owner" ||
                        event.target.value === "developer"
                      ) {
                        setAccountRole(event.target.value);
                      }
                    }}
                  >
                    <option value="product_owner">Product Owner</option>
                    <option value="developer">Developer</option>
                  </select>
                </label>
                <Button type="submit" variant="primary" loading={createAccount.isPending}>
                  Create account
                </Button>
              </form>
            </Card>
          </section>

          <section className="access-section">
            <div className="section-head">
              <div>
                <h2 className="section-title">Existing accounts</h2>
                <p>Change an account’s email, password, or user type.</p>
              </div>
              <Chip tone="outline">{managedUsers.length} accounts</Chip>
            </div>
            {managedUsersQuery.isLoading ? (
              <Card className="state-card" pad><strong>Loading accounts…</strong></Card>
            ) : managedUsersQuery.isError ? (
              <Card className="state-card" pad>
                <strong>Could not load accounts</strong>
                <p>{errorMessage(managedUsersQuery.error)}</p>
              </Card>
            ) : managedUsersQuery.data?.length ? (
              <div className="admin-account-list">
                <details
                  ref={accountPickerRef}
                  className="access-select admin-account-picker"
                >
                  <summary className="access-select__trigger">
                    <span className="admin-account-picker__trigger-label">
                      {selectedManagedUser
                        ? `${selectedManagedUser.name} · ${selectedManagedUser.email}`
                        : "Choose an account to manage"}
                    </span>
                    <ChevronDown className="access-select__chevron" size={16} />
                  </summary>
                  <div className="access-select__menu admin-account-picker__menu">
                    <input
                      type="search"
                      className="input access-select__search"
                      aria-label="Search accounts by name or email"
                      placeholder="Search by name or email"
                      value={accountSearch}
                      onChange={(event) => setAccountSearch(event.target.value)}
                    />
                    {filteredManagedUsers.length ? (
                      <div className="admin-account-picker__options">
                        {filteredManagedUsers.map((user) => (
                          <button
                            key={user.id}
                            type="button"
                            className="admin-account-picker__option"
                            onClick={() => {
                              setSelectedAccountId(user.id);
                              setAccountSearch("");
                              if (accountPickerRef.current) {
                                accountPickerRef.current.open = false;
                              }
                            }}
                          >
                            <span>
                              <strong>{user.name || user.email}</strong>
                              <small>{user.email}</small>
                            </span>
                            <Chip tone="outline">
                              {user.role === "product_owner" ? "Product Owner" : "Developer"}
                            </Chip>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="access-select__empty">No accounts match that search.</p>
                    )}
                  </div>
                </details>
                {selectedManagedUser && (
                  <AdminUserRow
                    key={selectedManagedUser.id}
                    user={selectedManagedUser}
                    saving={
                      updateAccount.isPending &&
                      updateAccount.variables?.userId === selectedManagedUser.id
                    }
                    deleting={
                      deleteAccount.isPending &&
                      deleteAccount.variables === selectedManagedUser.id
                    }
                    onSave={(account) =>
                      updateAccount.mutate({ userId: selectedManagedUser.id, account })
                    }
                    onDelete={() => deleteAccount.mutate(selectedManagedUser.id)}
                  />
                )}
              </div>
            ) : (
              <Card className="state-card" pad>
                <strong>No accounts yet</strong>
                <p>Create a Product Owner or Developer account above.</p>
              </Card>
            )}
          </section>
        </div>
      </div>
    );
  }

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
              <p>Administrators create accounts. Assign Developers to the projects they may view.</p>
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
