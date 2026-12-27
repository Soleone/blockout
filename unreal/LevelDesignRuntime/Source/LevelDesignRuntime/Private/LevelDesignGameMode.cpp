#include "LevelDesignGameMode.h"

#include "LevelDesignCharacter.h"

ALevelDesignGameMode::ALevelDesignGameMode()
{
	DefaultPawnClass = ALevelDesignCharacter::StaticClass();
}
