-- Training is gone, and products can show a built-in 3D model.
drop table training_programs;
update users set permissions = permissions - 'training';
alter table products add column model text not null default '';
