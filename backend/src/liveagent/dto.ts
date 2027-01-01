/** StaffUserDTO (contract §4.2). Expects a staffUser row with `contact` and `tenant` included. */
export function toStaffUserDTO(u: any) {
  return {
    id: u.id,
    email: u.email,
    role: u.role,
    tenantId: u.tenantId,
    tenantName: u.tenant?.name ?? '',
    contactId: u.contactId ?? null,
    firstName: u.contact?.firstName ?? null,
    lastName: u.contact?.lastName ?? null,
    nmlsId: u.contact?.nmlsId ?? null,
    extension: u.contact?.extension ?? null,
  };
}
